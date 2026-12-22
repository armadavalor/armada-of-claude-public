// AUDIT: quiet weekly/monthly report. Pure computation and markdown; the IO is in auditIo.ts.
import type { AuditReport, Share, Span, Upkeep } from '../types'
import { normalizePath, plural } from './lib'
import type { Project } from './lib'

export type { AuditReport, LessonRow, Share, Span, Upkeep } from '../types'
export type LessonEntry = { date: string; text: string; isPromoted: boolean }
export type WorkClass = 'tool' | 'product' | 'other'

/** The reflect mod's "second time" threshold: the word overlap two texts need to count as the same lesson. */
export const REPEAT_THRESHOLD = 0.6
const MIN_TOKENS_FOR_MATCH = 3
const MIN_TOKEN_CHARS = 3
const DAY_MS = 86_400_000
const THURSDAY_OFFSET = 3
const PROMOTED_MARK = '→ CLAUDE.md'
const DONT_HEADING = /^##\s+Don['’]t\b/
const PLACEHOLDER = /^<[^>]*>$/
const LESSON_LINE = /^-\s+(\d{4}-\d{2}-\d{2})\s*(?:\|\s*[A-Z-]+\s*\|)?\s*:?\s*(.+)$/u
const CHECK_SUMMARY = /Summary:\s*(\d+)\s*warnings,\s*(\d+)\s*info/

const pad = (n: number) => String(n).padStart(2, '0')
export const localDay = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// --- periods ---

/** ISO 8601 week: starts on Monday, numbered by the year of its Thursday. */
export const weekSpan = (ms: number): Span => {
  const d = new Date(ms)
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7), 12)
  const thursday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + THURSDAY_OFFSET, 12)
  const jan1 = new Date(thursday.getFullYear(), 0, 1, 12)
  const week = 1 + Math.floor(Math.round((thursday.getTime() - jan1.getTime()) / DAY_MS) / 7)
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6, 12)
  return { kind: 'week', key: `${thursday.getFullYear()}-W${pad(week)}`, from: localDay(monday.getTime()), to: localDay(sunday.getTime()) }
}

export const monthSpan = (ms: number): Span => {
  const d = new Date(ms)
  const first = new Date(d.getFullYear(), d.getMonth(), 1, 12)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12)
  return { kind: 'month', key: `${first.getFullYear()}-${pad(first.getMonth() + 1)}`, from: localDay(first.getTime()), to: localDay(last.getTime()) }
}

const dayBefore = (day: string): number => new Date(`${day}T12:00:00`).getTime() - DAY_MS

/**
 * Reports to produce: the current week and month once a day (interim report);
 * the week and month that ended, once more until their final report is written.
 */
export const pendingSpans = (now: number, lastDay: string | null, finals: ReadonlySet<string>): Span[] => {
  const week = weekSpan(now)
  const month = monthSpan(now)
  const current = lastDay === localDay(now) ? [] : [week, month]
  const previous = [weekSpan(dayBefore(week.from)), monthSpan(dayBefore(month.from))].filter(s => !finals.has(s.key))
  return [...current, ...previous]
}

export const isClosed = (span: Span, now: number): boolean => span.to < localDay(now)

// --- rule effect ---

const tokenize = (text: string): Set<string> =>
  new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= MIN_TOKEN_CHARS))

/** Shared words / size of the smaller set; same as reflect's tokenOverlap. */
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

/** Lessons written in the period, those that repeat an earlier one, and (of all time) those promoted to CLAUDE.md. */
export const lessonStats = (entries: readonly LessonEntry[], span: Span) => {
  const isIn = (e: LessonEntry) => e.date >= span.from && e.date <= span.to
  const repeats = entries.filter((e, i) => isIn(e) && entries.slice(0, i).some(o => isSame(o.text, e.text)))
  return { newLessons: entries.filter(isIn).length, repeats: repeats.length, promoted: entries.filter(e => e.isPromoted).length }
}

/** The `## Don't` items of CLAUDE.md; the template placeholder is skipped. */
export const parseDonts = (claudeMd: string): string[] => {
  const lines = claudeMd.split(/\r?\n/)
  const start = lines.findIndex(l => DONT_HEADING.test(l))
  if (start < 0) return []
  const end = lines.findIndex((l, i) => i > start && /^#{1,2}\s/.test(l))
  return lines.slice(start + 1, end < 0 ? undefined : end)
    .flatMap(l => (/^-\s+/.test(l) ? [l.replace(/^-\s+/, '').trim()] : []))
    .filter(rule => rule && !PLACEHOLDER.test(rule))
}

/** Don't rules no lesson ever matched. */
export const idleRules = (rules: readonly string[], lessons: readonly string[]): string[] =>
  rules.filter(rule => !lessons.some(text => isSame(rule, text)))

// --- tool / product balance ---

const under = (cwd: string, roots: readonly Project[]) => {
  const here = normalizePath(cwd)
  return roots.some(p => {
    const root = normalizePath(p.root)
    return here === root || here.startsWith(`${root}/`)
  })
}

export const classify = (cwd: string, tools: readonly Project[], products: readonly Project[]): WorkClass =>
  !cwd ? 'other' : under(cwd, tools) ? 'tool' : under(cwd, products) ? 'product' : 'other'

type Usage = { tokens: number; sessions: number }
const NO_USAGE: Usage = { tokens: 0, sessions: 0 }

export const balanceOf = (
  sessions: readonly { cwd?: string; total: number }[], tools: readonly Project[], products: readonly Project[],
): Record<WorkClass, Usage> =>
  sessions.reduce<Record<WorkClass, Usage>>((acc, s) => {
    const k = classify(s.cwd ?? '', tools, products)
    return { ...acc, [k]: { tokens: acc[k].tokens + s.total, sessions: acc[k].sessions + 1 } }
  }, { tool: NO_USAGE, product: NO_USAGE, other: NO_USAGE })

/** Product/tool percent over the sum of those two only; null when both are empty. */
export const shareOf = (product: number, tool: number): { product: number; tool: number } | null => {
  const total = product + tool
  if (total <= 0) return null
  const u = Math.round((product / total) * 100)
  return { product: u, tool: 100 - u }
}

// --- upkeep ---

export const parseCheckSummary = (out: string): { warnings: number; info: number } | null => {
  const m = CHECK_SUMMARY.exec(out)
  return m ? { warnings: Number(m[1]), info: Number(m[2]) } : null
}

// --- output ---

const repeatTotal = (r: AuditReport) => r.lessons.reduce((n, l) => n + l.repeats, 0)

export const summaryLine = (r: AuditReport): string => {
  const share = shareOf(r.product.tokens, r.tool.tokens)
  const balance = share ? `product ${share.product}% · tool ${share.tool}%` : 'no spend'
  return `AUDIT ${r.span.kind}: ${balance} · repeated lessons ${repeatTotal(r)}`
}

const stamp = (ms: number) => {
  const d = new Date(ms)
  return `${localDay(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const balanceTable = (r: AuditReport): string[] => {
  const share = shareOf(r.product.tokens, r.tool.tokens)
  const row = (label: string, s: Share, pct: number | undefined) =>
    `| ${label} | ${s.tokens}${pct === undefined ? '' : ` (${pct}%)`} | ${s.sessions} | ${s.commits} |`
  return [
    '## Tool / product balance', '',
    '| work | tokens | sessions | commits |', '|---|---|---|---|',
    row('product', r.product, share?.product), row('tool', r.tool, share?.tool), row('other', r.other, undefined),
    '', '_Percent is over the product + tool token total only; "other" is folders that are not configured._',
  ]
}

const lessonTable = (r: AuditReport): string[] => {
  const idle = r.lessons.flatMap(l => l.idle.map(rule => `- **${l.name}**: ${rule}`))
  return [
    '## Rule effect', '',
    "| project | new lessons | repeats | promoted (total) | Don't rules | never triggered |", '|---|---|---|---|---|---|',
    ...r.lessons.map(l => `| ${l.name} | ${l.newLessons} | ${l.repeats} | ${l.promoted} | ${l.rules} | ${l.idle.length} |`),
    ...(idle.length ? ['', "Don't rules that never triggered:", ...idle] : []),
  ]
}

const upkeepLines = (u: Upkeep): string[] => [
  '## Upkeep', '',
  `- memory check: ${plural(u.warnings, 'warning')}, ${u.info} info (${plural(u.checked, 'repo')})`,
  u.drift === null ? '- kit drift: unreadable' : `- kit drift: ${plural(u.drift, 'file')}, ${u.review ?? 0} to review`,
  `- archive: ${u.archiveTotal} in total, ${u.archiveNew} new in this period`,
]

export const renderReport = (r: AuditReport): string => [
  `# AUDIT · ${r.span.kind} ${r.span.key} (${r.span.from} → ${r.span.to})`, '',
  `${summaryLine(r)}  `,
  `_generated ${stamp(r.at)} · ${r.isFinal ? 'final report' : 'interim report (period still running)'}_`, '',
  ...balanceTable(r), '',
  ...lessonTable(r), '',
  ...upkeepLines(r.upkeep), '',
].join('\n')
