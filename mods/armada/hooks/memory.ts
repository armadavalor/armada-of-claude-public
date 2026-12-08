// Project memory: pure parsing/rendering for docs/DEVIR.md, KARARLAR.md, KANONIK.md.
// IO (fs, git, gh, model) lives in register.tsx: the validator follows $ only within one file.
import { clip } from './lib'

export const DOCS = {
  devir: 'docs/DEVIR.md',
  kararlar: 'docs/KARARLAR.md',
  kanonik: 'docs/KANONIK.md',
} as const

const DAY = 86_400_000
export const MEMORY_CAP = 6_000
export const DECISION_LIMIT = 15
export const ISSUE_LIMIT = 10
export const EXPIRY_WARN_DAYS = 30
export const STALE_DEVIR_DAYS = 7
export const STALE_DEVIR_COMMITS = 10
const DEVIR_BUDGET = 2_500
const DECISION_CHARS = 160
const AUTO_PROMPTS = 3

/** Case- and diacritic-insensitive key: "Aktİf" / "aktif" -> "AKTIF". */
export const fold = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim()

const stripComments = (md: string): string => md.replace(/<!--[\s\S]*?-->/g, '')

// ---------- markdown tables ----------

type Table = { header: string[]; rows: string[][] }

const cells = (line: string): string[] =>
  line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())

const isSeparator = (line: string): boolean => /^\|?[\s:|-]*-{2,}[\s:|-]*$/.test(line.trim())

export const parseTables = (md: string): Table[] => {
  const lines = stripComments(md).split(/\r?\n/)
  const tables: Table[] = []
  let current: Table | null = null
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]?.trim() ?? ''
    if (!line.startsWith('|')) {
      current = null
      continue
    }
    if (current) {
      current.rows.push(cells(line))
      continue
    }
    if (isSeparator(lines[i + 1] ?? '')) {
      current = { header: cells(line).map(fold), rows: [] }
      tables.push(current)
      i += 1
    }
  }
  return tables
}

const colIndex = (header: string[], names: string[]): number => header.findIndex(h => names.includes(h))
const cellAt = (row: string[], index: number): string => (index >= 0 ? (row[index] ?? '') : '')

// ---------- decisions ----------

export type Decision = { id: string; date: string; status: string; text: string }
export type DecisionSet = { active: Decision[]; hasStatus: boolean; total: number }

const ID_PATTERN = /[A-Z]+-\d+/gi

/**
 * Append-only decision log. A row is active when its status is AKTIF (or the
 * table has no status column at all) and no later row names it in "Yerine".
 */
export const parseDecisions = (md: string): DecisionSet => {
  const tables = parseTables(md).filter(t => colIndex(t.header, ['KARAR', 'DECISION']) >= 0)
  const rows = tables.flatMap(t => {
    const idx = {
      id: colIndex(t.header, ['NO', 'ID', '#']),
      date: colIndex(t.header, ['TARIH', 'DATE']),
      status: colIndex(t.header, ['DURUM', 'STATUS']),
      text: colIndex(t.header, ['KARAR', 'DECISION']),
      note: colIndex(t.header, ['NOT', 'NOTE', 'NEDEN']),
      replaces: colIndex(t.header, ['YERINE', 'REPLACES', 'SUPERSEDES']),
    }
    return t.rows.map(r => ({
      id: cellAt(r, idx.id),
      date: cellAt(r, idx.date),
      status: fold(cellAt(r, idx.status)),
      text: [cellAt(r, idx.text), cellAt(r, idx.note)].filter(c => c && c !== '-').join(' — '),
      replaces: cellAt(r, idx.replaces),
      hasStatus: idx.status >= 0,
    }))
  }).filter(r => r.text)
  const superseded = new Set(rows.flatMap(r => (r.replaces.match(ID_PATTERN) ?? []).map(fold)))
  const hasStatus = rows.length === 0 || rows.every(r => r.hasStatus)
  const active = rows
    .filter(r => (r.hasStatus ? r.status.startsWith('AKTIF') : true))
    .filter(r => !(r.id && superseded.has(fold(r.id))))
    .map(({ id, date, status, text }) => ({ id, date, status, text }))
  return { active, hasStatus, total: rows.length }
}

// ---------- canonical paths + expiring items ----------

export type CanonicalPath = { asset: string; path: string; note: string }

export const parseCanonical = (md: string): CanonicalPath[] =>
  parseTables(md)
    .filter(t => colIndex(t.header, ['VARLIK', 'ASSET']) >= 0)
    .flatMap(t => {
      const asset = colIndex(t.header, ['VARLIK', 'ASSET'])
      const path = colIndex(t.header, ['GECERLI YOL', 'YOL', 'PATH'])
      const note = colIndex(t.header, ['NOT', 'NOTE'])
      return t.rows.map(r => ({ asset: cellAt(r, asset), path: cellAt(r, path), note: cellAt(r, note) }))
    })
    .filter(c => c.asset && c.path && c.path !== '-')

export type Expiring = { date: string; what: string; daysLeft: number }

/** Lines like "- 2026-11-01 | alan adı | registrar" anywhere outside comments. */
export const expiringItems = (md: string, now: number, warnDays = EXPIRY_WARN_DAYS): Expiring[] =>
  stripComments(md)
    .split(/\r?\n/)
    .map(l => /^\s*[-*]\s*(\d{4}-\d{2}-\d{2})\s*\|\s*(.+)$/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map(m => ({ date: m[1] ?? '', what: clip((m[2] ?? '').replace(/\s*\|\s*/g, ' · '), 100), at: Date.parse(m[1] ?? '') }))
    .filter(x => Number.isFinite(x.at))
    .map(x => ({ date: x.date, what: x.what, daysLeft: Math.ceil((x.at - now) / DAY) }))
    .filter(x => x.daysLeft <= warnDays)

// ---------- DEVIR document ----------

export type DevirMeta = { date: string; author: string; commit: string }

const DEVIR_META = /<!--\s*devir\s*[:|]\s*([^|]*?)\s*\|\s*yazan:\s*([^|]*?)\s*\|\s*commit:\s*([^\s|]*)\s*-->/i
const AUTO_BLOCK = /<!-- oto:başla -->[\s\S]*?<!-- oto:bitti -->\n?/

export const parseDevirMeta = (md: string): DevirMeta | null => {
  const m = DEVIR_META.exec(md)
  return m ? { date: m[1] ?? '', author: m[2] ?? '', commit: m[3] ?? '' } : null
}

export const devirHeader = (m: DevirMeta): string =>
  `<!-- devir: ${m.date} | yazan: ${m.author} | commit: ${m.commit || '-'} -->`

const pad2 = (n: number) => String(n).padStart(2, '0')

/** Local "YYYY-MM-DD HH:mm". */
export const stamp = (at: number): string => {
  const d = new Date(at)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export const parseStamp = (s: string): number => {
  const at = Date.parse(s.trim().replace(' ', 'T'))
  return Number.isFinite(at) ? at : 0
}

const SECRET_PATTERNS: readonly RegExp[] = [
  /(api[_-]?key|token|secret|password|parola|şifre|sifre)\s*[:=]\s*\S+/gi,
  /\b[A-Za-z0-9_\-]{32,}\b/g,
  /\b(sk|pk|ghp|gho|xox[abp])[-_][A-Za-z0-9_\-]{8,}/g,
]

/** Best-effort scrub before anything from the conversation lands in a repo file. */
export const redact = (text: string): string =>
  SECRET_PATTERNS.reduce((t, re) => t.replace(re, '‹gizli›'), text)

export type GitFacts = { head: string; log: string[]; dirty: number; diffStat: string }

export const renderDevirDoc = (p: { at: number; author: string; summary: string; git: GitFacts }): string => {
  const body = p.summary.includes('## ') ? p.summary.trim() : `## Şu an\n${p.summary.trim()}`
  const gitLines = [
    '## Git (araçtan, modelden değil)',
    ...p.git.log.map(l => `- ${l}`),
    `- Çalışma ağacı: ${p.git.dirty ? `${p.git.dirty} değişik dosya` : 'temiz'}${p.git.diffStat ? ` (${p.git.diffStat})` : ''}`,
  ]
  return [
    devirHeader({ date: stamp(p.at), author: p.author, commit: p.git.head }),
    '# Devir notu',
    '<!-- /devir üzerine yazar; elle düzeltirsen "yazan: kullanıcı" yap. ≤40 satır. Geçmiş git log\'da, kararlar KARARLAR.md\'de. -->',
    '',
    redact(body),
    '',
    ...gitLines,
    '',
  ].join('\n')
}

/**
 * The machine-written "last session" block quotes the user's requests, so it lives in
 * the git dir (never committable), not in docs/DEVIR.md.
 */
export const AUTO_FILE = 'armada-devir-oto.md'

const AUTO_STAMP = /## Son oturum \(otomatik · (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/

export const renderAutoBlock = (p: { at: number; reason: string; prompts: string[]; head: string; dirty: number; session?: string }): string => {
  const asks = p.prompts.slice(-AUTO_PROMPTS).map(t => `"${clip(redact(t), 100)}"`).join(', ')
  return [
    '<!-- oto:başla -->',
    ...(p.session ? [`<!-- oturum: ${p.session} -->`] : []),
    `## Son oturum (otomatik · ${stamp(p.at)} · ${p.reason})`,
    `- İstekler: ${asks || '—'}`,
    `- Git: ${p.head || '?'} · ${p.dirty ? `${p.dirty} değişik dosya` : 'temiz'}`,
    "- Not: model özeti değil; bu istekler /devir'e girmedi.",
    '<!-- oto:bitti -->',
    '',
  ].join('\n')
}

export const hasAutoBlock = (md: string): boolean => AUTO_BLOCK.test(md)

export const AUTO_KEEP = 3

const autoBlocks = (md: string): string[] => md.match(new RegExp(AUTO_BLOCK.source, 'g')) ?? []

/** Sidecar shared by parallel sessions: this session's block replaces its older one; the last AUTO_KEEP stay. */
export const appendAutoBlock = (existing: string | null, block: string, session: string): string => {
  const mine = `<!-- oturum: ${session} -->`
  const others = autoBlocks(existing ?? '').filter(b => !session || !b.includes(mine))
  return [...others, block].slice(-AUTO_KEEP).map(b => b.replace(/\n?$/, '\n')).join('\n')
}

/** Removes a block older kit versions wrote into DEVIR.md itself. */
export const stripAutoBlock = (md: string): string => `${md.replace(AUTO_BLOCK, '').replace(/\s+$/, '')}\n`

/** Session-start view: curated DEVIR plus the auto block, unless /devir was written after it. */
export const withAutoBlock = (devir: string | null, auto: string | null): string | null => {
  const blocks = autoBlocks(auto ?? '').filter(b => AUTO_STAMP.test(b))
  if (blocks.length === 0) return devir
  const meta = devir ? parseDevirMeta(devir) : null
  const devirAt = meta ? parseStamp(meta.date) : 0
  const newer = blocks.filter(b => parseStamp(AUTO_STAMP.exec(b)?.[1] ?? '') >= devirAt).join('\n')
  if (!newer) return devir
  return devir ? `${devir.replace(/\s+$/, '')}\n\n${newer}` : newer
}

// ---------- session context ----------

export type MemoryInput = {
  now: number
  devir: string | null
  commitsSinceDevir: number | null
  kararlar: string | null
  kanonik: string | null
  issues: readonly { number: number; title: string }[]
}

/** Drops headings whose body is empty or only "—" placeholders. */
const dropEmptySections = (md: string): string =>
  md
    .split(/^(?=#### )/m)
    .filter(part => !/^#### [^\n]*(?:\s|[-*—])*$/.test(part))
    .join('')

const cleanDevir = (md: string): string =>
  dropEmptySections(stripComments(md).replace(/^# .*$/m, '').replace(/^#{1,3} /gm, '#### '))
    .replace(/\n{3,}/g, '\n\n')
    .trim()

const devirSection = (m: MemoryInput): string[] => {
  if (!m.devir) return []
  const body = cleanDevir(m.devir)
  if (!body) return []
  const meta = parseDevirMeta(m.devir)
  const age = meta ? Math.floor((m.now - parseStamp(meta.date)) / DAY) : null
  const since = m.commitsSinceDevir
  const facts = [meta?.date, meta ? `yazan ${meta.author}` : null, since === null ? null : `${since} commit önce`]
  const isStale = (age !== null && age >= STALE_DEVIR_DAYS) || (since !== null && since >= STALE_DEVIR_COMMITS)
  return [
    `### Devir (${facts.filter(Boolean).join(' · ') || 'tarih yok'})`,
    ...(isStale ? [`⚠ Devir eski (${age ?? '?'} gün, ${since ?? '?'} commit): yön dışında güvenme, önce git log'a bak.`] : []),
    body.length > DEVIR_BUDGET ? `${body.slice(0, DEVIR_BUDGET)}…` : body,
  ]
}

const decisionSection = (md: string | null): string[] => {
  if (!md) return []
  const d = parseDecisions(md)
  if (d.active.length === 0) return []
  const shown = d.active.slice(-DECISION_LIMIT)
  const hidden = d.active.length - shown.length
  return [
    `### Aktif kararlar (${d.active.length})`,
    ...(d.hasStatus ? [] : ['⚠ Karar tablosunda durum sütunu yok: eski satırlar geçersiz olabilir; çelişkide sor.']),
    ...shown.map(r => `- ${[r.id, r.date].filter(Boolean).join(' ')}: ${clip(r.text, DECISION_CHARS)}`),
    ...(hidden > 0 ? [`${hidden} aktif karar daha var, dosyayı oku: ${DOCS.kararlar}`] : []),
  ]
}

const canonicalSection = (md: string | null, now: number): string[] => {
  if (!md) return []
  const paths = parseCanonical(md)
  const expiring = expiringItems(md, now)
  if (paths.length === 0 && expiring.length === 0) return []
  return [
    '### Kanonik yollar (tek geçerli kaynak; burada yoksa sor)',
    ...paths.map(c => `- ${c.asset}: ${c.path}${c.note ? ` (${clip(c.note, 60)})` : ''}`),
    ...expiring.map(x => `⚠ Süreli: ${x.date} ${x.what} — ${x.daysLeft < 0 ? 'SÜRESİ GEÇTİ' : `${x.daysLeft} gün kaldı`}`),
  ]
}

const issueSection = (issues: MemoryInput['issues']): string[] =>
  issues.length === 0
    ? []
    : [`### Açık issue'lar (${issues.length})`, ...issues.slice(0, ISSUE_LIMIT).map(i => `- #${i.number} ${clip(i.title, 90)}`)]

const MEMORY_INTRO = [
  '## Proje hafızası (oturum başında docs/ altından okundu)',
  'Kod ve git bu notlarla çelişirse kod kazanır; çelişkiyi tek satırla sor ve KARARLAR.md\'ye işle. `_arsiv/` ve `durum: arşiv` dosyaları geçerli değildir.',
]

export const buildMemoryContext = (m: MemoryInput): string | null => {
  const parts = [
    { text: devirSection(m).join('\n'), cut: true },
    { text: decisionSection(m.kararlar).join('\n'), cut: true },
    // Canonical paths and expiry warnings are never cut: they are the rules the session must not miss.
    { text: canonicalSection(m.kanonik, m.now).join('\n'), cut: false },
    { text: issueSection(m.issues).join('\n'), cut: true },
  ].filter(p => p.text)
  if (parts.length === 0) return null
  const join = (texts: string[]) => [...MEMORY_INTRO, ...texts].join('\n\n')
  let over = join(parts.map(p => p.text)).length - MEMORY_CAP
  // Over the cap: shorten issues, then decisions, then devir, each from its end.
  const texts = parts.map(p => p.text)
  for (let i = parts.length - 1; i >= 0 && over > 0; i -= 1) {
    if (!parts[i]?.cut) continue
    const t = texts[i] ?? ''
    const keep = Math.max(0, t.length - over - 1)
    texts[i] = `${t.slice(0, keep)}…`
    over -= t.length - texts[i].length
  }
  return join(texts)
}

export const DEVIR_SYSTEM = [
  'Türkçe yaz. Bir yazılım projesinin devir notunu güncelliyorsun.',
  'Çıktı yalnız şu altı başlık, her biri "## " ile ve bu sırayla: Yön, Şu an, Yarım kalan, Açık sorular, Açık çocuklar (id, iş, durum), Sıradaki adım.',
  'Açık çocuklar: bu oturumun başlattığı, bitmemiş ya da arşivlenmemiş çocuk oturumlar; her biri "- local_… · iş · durum". Yoksa "—".',
  'Toplam en fazla 25 satır, kısa maddeler. Boş başlığa "—" yaz.',
  'Yön bu oturumda değişmediyse önceki nottan aynen koru; değiştiyse "Yön değişti:" diye başla.',
  'Açık sorular yalnız kullanıcının sorduğu veya cevapsız kalan sorular; uydurma.',
  'Dosya yolu, komut, sayı uydurma; emin değilsen yazma. Git bilgisi ekleme. Anahtar, şifre, token yazma.',
  'Oturumda gerçek iş (kod, karar, plan, soru) yoksa başlık yazma, yalnız BOŞ yaz.',
].join(' ')

/** The model's answer when a session held no real work; nothing is written then. */
export const DEVIR_EMPTY = 'BOŞ'

export const isEmptyDevir = (text: string): boolean =>
  text.trim().replace(/[.\s]+$/, '').toLocaleUpperCase('tr') === DEVIR_EMPTY

const COMMAND_MARKERS = ['<command-name>', '<command-message>', '<command-args>', '<local-command-stdout>', '<local-command-caveat>']

/** A slash command or its echoed output, not conversation. */
export const isCommandText = (text: string): boolean => {
  const t = text.trim()
  return t.startsWith('/') || COMMAND_MARKERS.some(m => t.includes(m))
}

type Msg = { role: 'user' | 'assistant'; text: string }

/** Messages that carry actual work: non-empty and not slash-command noise. */
export const substantiveMessages = <M extends Msg>(msgs: readonly M[]): M[] =>
  msgs.filter(m => m.text.trim() !== '' && !isCommandText(m.text))

export const devirPrompt = (previous: string | null, transcript: string): string =>
  [
    'Önceki devir notu:',
    previous ? clip(stripComments(previous), 3_000) : '(yok)',
    '',
    'Bu oturumun son mesajları:',
    transcript || '(boş oturum)',
  ].join('\n')

// --- GitHub issues (pure parsing; the gh call itself lives in register.tsx)

export const GITHUB_SLUG = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/

export type Issue = { number: number; title: string }

export const parseIssues = (json: string): Issue[] => {
  if (!json.trim()) return []
  try {
    const parsed: unknown = JSON.parse(json)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((i): i is Issue => typeof i?.number === 'number' && typeof i?.title === 'string')
      .map(i => ({ number: i.number, title: i.title }))
  } catch {
    return []
  }
}
