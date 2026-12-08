// DENETİM: haftalık/aylık sessiz rapor. Saf hesap ve markdown; IO denetimIo.ts'te.
import type { DenetimReport, Share, Span, Upkeep } from '../types'
import { normalizePath } from './lib'
import type { Project } from './lib'

export type { DenetimReport, LessonRow, Share, Span, Upkeep } from '../types'
export type LessonEntry = { date: string; text: string; isPromoted: boolean }
export type WorkClass = 'arac' | 'urun' | 'diger'

/** reflect mod'unun "2. kez" eşiği; aynı ders sayılmak için gereken kelime örtüşmesi. */
export const REPEAT_THRESHOLD = 0.6
const MIN_TOKENS_FOR_MATCH = 3
const MIN_TOKEN_CHARS = 3
const DAY_MS = 86_400_000
const THURSDAY_OFFSET = 3
const PROMOTED_MARK = '→ CLAUDE.md'
const YAPMA_HEADING = /^##\s+YAPMA\b/
const PLACEHOLDER = /^<[^>]*>$/
const LESSON_LINE = /^-\s+(\d{4}-\d{2}-\d{2})\s*(?:\|\s*[A-ZÇĞİÖŞÜ-]+\s*\|)?\s*:?\s*(.+)$/u
const KONTROL_SUMMARY = /Özet:\s*(\d+)\s*uyarı,\s*(\d+)\s*bilgi/

const pad = (n: number) => String(n).padStart(2, '0')
export const localDay = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// --- dönemler ---

/** ISO 8601 hafta: Pazartesi başlar, yılın haftası o haftanın Perşembesine göre. */
export const weekSpan = (ms: number): Span => {
  const d = new Date(ms)
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7), 12)
  const thursday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + THURSDAY_OFFSET, 12)
  const jan1 = new Date(thursday.getFullYear(), 0, 1, 12)
  const week = 1 + Math.floor(Math.round((thursday.getTime() - jan1.getTime()) / DAY_MS) / 7)
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6, 12)
  return { kind: 'hafta', key: `${thursday.getFullYear()}-W${pad(week)}`, from: localDay(monday.getTime()), to: localDay(sunday.getTime()) }
}

export const monthSpan = (ms: number): Span => {
  const d = new Date(ms)
  const first = new Date(d.getFullYear(), d.getMonth(), 1, 12)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12)
  return { kind: 'ay', key: `${first.getFullYear()}-${pad(first.getMonth() + 1)}`, from: localDay(first.getTime()), to: localDay(last.getTime()) }
}

const dayBefore = (day: string): number => new Date(`${day}T12:00:00`).getTime() - DAY_MS

/**
 * Üretilecek raporlar: içinde bulunulan hafta ve ay günde bir kez (ara rapor);
 * biten hafta ve ay, kesin raporu yazılana kadar bir kez daha.
 */
export const pendingSpans = (now: number, lastDay: string | null, finals: ReadonlySet<string>): Span[] => {
  const week = weekSpan(now)
  const month = monthSpan(now)
  const current = lastDay === localDay(now) ? [] : [week, month]
  const previous = [weekSpan(dayBefore(week.from)), monthSpan(dayBefore(month.from))].filter(s => !finals.has(s.key))
  return [...current, ...previous]
}

export const isClosed = (span: Span, now: number): boolean => span.to < localDay(now)

// --- kural etkinliği ---

const trLower = (s: string) => s.replace(/I/g, 'ı').replace(/İ/g, 'i').toLowerCase()

const tokenize = (text: string): Set<string> =>
  new Set(trLower(text).split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= MIN_TOKEN_CHARS))

/** Ortak kelime / küçük kümenin boyu; reflect'in tokenOverlap'iyle aynı. */
export const tokenOverlap = (a: string, b: string): number => {
  const ta = tokenize(a)
  const tb = tokenize(b)
  const smaller = Math.min(ta.size, tb.size)
  if (smaller < MIN_TOKENS_FOR_MATCH) return 0
  let shared = 0
  for (const w of ta) if (tb.has(w)) shared += 1
  return shared / smaller
}

const isSame = (a: string, b: string) => tokenOverlap(a, b) >= REPEAT_THRESHOLD

export const parseLessonEntries = (doc: string): LessonEntry[] =>
  doc.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/).flatMap(line => {
    const m = LESSON_LINE.exec(line)
    const [, date, body] = m ?? []
    if (!date || !body) return []
    const text = body.trim()
    return [{ date, text, isPromoted: text.includes(PROMOTED_MARK) }]
  })

/** Dönemde yazılan, daha önceki bir dersi tekrarlayan ve (tüm zamanlarda) CLAUDE.md'ye terfi eden dersler. */
export const lessonStats = (entries: readonly LessonEntry[], span: Span) => {
  const isIn = (e: LessonEntry) => e.date >= span.from && e.date <= span.to
  const repeats = entries.filter((e, i) => isIn(e) && entries.slice(0, i).some(o => isSame(o.text, e.text)))
  return { newLessons: entries.filter(isIn).length, repeats: repeats.length, promoted: entries.filter(e => e.isPromoted).length }
}

/** CLAUDE.md'deki `## YAPMA` maddeleri; şablon yer tutucusu atlanır. */
export const parseYapma = (claudeMd: string): string[] => {
  const lines = claudeMd.split(/\r?\n/)
  const start = lines.findIndex(l => YAPMA_HEADING.test(l))
  if (start < 0) return []
  const end = lines.findIndex((l, i) => i > start && /^#{1,2}\s/.test(l))
  return lines.slice(start + 1, end < 0 ? undefined : end)
    .flatMap(l => (/^-\s+/.test(l) ? [l.replace(/^-\s+/, '').trim()] : []))
    .filter(rule => rule && !PLACEHOLDER.test(rule))
}

/** Hiçbir dersin karşılık gelmediği YAPMA kuralları. */
export const idleRules = (rules: readonly string[], lessons: readonly string[]): string[] =>
  rules.filter(rule => !lessons.some(text => isSame(rule, text)))

// --- araç / ürün dengesi ---

const under = (cwd: string, roots: readonly Project[]) => {
  const here = normalizePath(cwd)
  return roots.some(p => {
    const root = normalizePath(p.root)
    return here === root || here.startsWith(`${root}/`)
  })
}

export const classify = (cwd: string, tools: readonly Project[], products: readonly Project[]): WorkClass =>
  !cwd ? 'diger' : under(cwd, tools) ? 'arac' : under(cwd, products) ? 'urun' : 'diger'

type Usage = { tokens: number; sessions: number }
const NO_USAGE: Usage = { tokens: 0, sessions: 0 }

export const balanceOf = (
  sessions: readonly { cwd?: string; total: number }[], tools: readonly Project[], products: readonly Project[],
): Record<WorkClass, Usage> =>
  sessions.reduce<Record<WorkClass, Usage>>((acc, s) => {
    const k = classify(s.cwd ?? '', tools, products)
    return { ...acc, [k]: { tokens: acc[k].tokens + s.total, sessions: acc[k].sessions + 1 } }
  }, { arac: NO_USAGE, urun: NO_USAGE, diger: NO_USAGE })

/** Ürün/araç yüzdesi yalnız ikisinin toplamı üzerinden; ikisi de boşsa null. */
export const shareOf = (urun: number, arac: number): { urun: number; arac: number } | null => {
  const total = urun + arac
  if (total <= 0) return null
  const u = Math.round((urun / total) * 100)
  return { urun: u, arac: 100 - u }
}

// --- bakım ---

export const parseKontrolSummary = (out: string): { uyari: number; bilgi: number } | null => {
  const m = KONTROL_SUMMARY.exec(out)
  return m ? { uyari: Number(m[1]), bilgi: Number(m[2]) } : null
}

// --- çıktı ---

const repeatTotal = (r: DenetimReport) => r.lessons.reduce((n, l) => n + l.repeats, 0)

export const summaryLine = (r: DenetimReport): string => {
  const share = shareOf(r.urun.tokens, r.arac.tokens)
  const balance = share ? `ürün %${share.urun} · araç %${share.arac}` : 'harcama yok'
  return `DENETİM ${r.span.kind}: ${balance} · tekrar eden ders ${repeatTotal(r)}`
}

const stamp = (ms: number) => {
  const d = new Date(ms)
  return `${localDay(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const balanceTable = (r: DenetimReport): string[] => {
  const share = shareOf(r.urun.tokens, r.arac.tokens)
  const row = (label: string, s: Share, pct: number | undefined) =>
    `| ${label} | ${s.tokens}${pct === undefined ? '' : ` (%${pct})`} | ${s.sessions} | ${s.commits} |`
  return [
    '## Araç / ürün dengesi', '',
    '| iş | token | oturum | commit |', '|---|---|---|---|',
    row('ürün', r.urun, share?.urun), row('araç', r.arac, share?.arac), row('diğer', r.diger, undefined),
    '', '_Yüzde yalnız ürün + araç token toplamı üzerinden; "diğer" yapılandırılmamış klasörler._',
  ]
}

const lessonTable = (r: DenetimReport): string[] => {
  const idle = r.lessons.flatMap(l => l.idle.map(rule => `- **${l.name}**: ${rule}`))
  return [
    '## Kural etkinliği', '',
    '| proje | yeni ders | tekrar | terfi (toplam) | YAPMA kuralı | hiç tetiklenmeyen |', '|---|---|---|---|---|---|',
    ...r.lessons.map(l => `| ${l.name} | ${l.newLessons} | ${l.repeats} | ${l.promoted} | ${l.rules} | ${l.idle.length} |`),
    ...(idle.length ? ['', 'Hiç tetiklenmeyen YAPMA kuralları:', ...idle] : []),
  ]
}

const upkeepLines = (u: Upkeep): string[] => [
  '## Bakım yükü', '',
  `- hafıza kontrol: ${u.uyari} uyarı, ${u.bilgi} bilgi (${u.checked} repo)`,
  u.drift === null ? '- kit drift: okunamadı' : `- kit drift: ${u.drift} dosya, ${u.review ?? 0} inceleme`,
  `- arşiv: toplam ${u.arsivTotal}, bu dönem yeni ${u.arsivNew}`,
]

export const renderReport = (r: DenetimReport): string => [
  `# DENETİM · ${r.span.kind} ${r.span.key} (${r.span.from} → ${r.span.to})`, '',
  `${summaryLine(r)}  `,
  `_üretildi ${stamp(r.at)} · ${r.isFinal ? 'kesin rapor' : 'ara rapor (dönem sürüyor)'}_`, '',
  ...balanceTable(r), '',
  ...lessonTable(r), '',
  ...upkeepLines(r.upkeep), '',
].join('\n')
