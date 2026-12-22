// Project memory: pure parsing/rendering for docs/HANDOFF.md, DECISIONS.md, CANONICAL.md.
// IO (fs, git, gh, model) lives in register.tsx: the validator follows $ only within one file.
import { clip, plural } from './lib'

export const DOCS = {
  handoff: 'docs/HANDOFF.md',
  decisions: 'docs/DECISIONS.md',
  canonical: 'docs/CANONICAL.md',
} as const

const DAY = 86_400_000
export const MEMORY_CAP = 6_000
export const DECISION_LIMIT = 15
export const ISSUE_LIMIT = 10
export const EXPIRY_WARN_DAYS = 30
export const STALE_HANDOFF_DAYS = 7
export const STALE_HANDOFF_COMMITS = 10
const HANDOFF_BUDGET = 2_500
const DECISION_CHARS = 160
const AUTO_PROMPTS = 3

/** Case- and diacritic-insensitive key: "Áctive" / "active" -> "ACTIVE". */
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
 * Append-only decision log. A row is active when its status is ACTIVE (or the
 * table has no status column at all) and no later row names it in "Replaces".
 */
export const parseDecisions = (md: string): DecisionSet => {
  const tables = parseTables(md).filter(t => colIndex(t.header, ['DECISION']) >= 0)
  const rows = tables.flatMap(t => {
    const idx = {
      id: colIndex(t.header, ['NO', 'ID', '#']),
      date: colIndex(t.header, ['DATE']),
      status: colIndex(t.header, ['STATUS']),
      text: colIndex(t.header, ['DECISION']),
      note: colIndex(t.header, ['NOTE', 'REASON']),
      replaces: colIndex(t.header, ['REPLACES', 'SUPERSEDES']),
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
    .filter(r => (r.hasStatus ? r.status.startsWith('ACTIVE') : true))
    .filter(r => !(r.id && superseded.has(fold(r.id))))
    .map(({ id, date, status, text }) => ({ id, date, status, text }))
  return { active, hasStatus, total: rows.length }
}

// ---------- canonical paths + expiring items ----------

export type CanonicalPath = { asset: string; path: string; note: string }

export const parseCanonical = (md: string): CanonicalPath[] =>
  parseTables(md)
    .filter(t => colIndex(t.header, ['ASSET']) >= 0)
    .flatMap(t => {
      const asset = colIndex(t.header, ['ASSET'])
      const path = colIndex(t.header, ['VALID PATH', 'PATH'])
      const note = colIndex(t.header, ['NOTE'])
      return t.rows.map(r => ({ asset: cellAt(r, asset), path: cellAt(r, path), note: cellAt(r, note) }))
    })
    .filter(c => c.asset && c.path && c.path !== '-')

export type Expiring = { date: string; what: string; daysLeft: number }

/** Lines like "- 2026-11-01 | domain name | registrar" anywhere outside comments. */
export const expiringItems = (md: string, now: number, warnDays = EXPIRY_WARN_DAYS): Expiring[] =>
  stripComments(md)
    .split(/\r?\n/)
    .map(l => /^\s*[-*]\s*(\d{4}-\d{2}-\d{2})\s*\|\s*(.+)$/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map(m => ({ date: m[1] ?? '', what: clip((m[2] ?? '').replace(/\s*\|\s*/g, ' · '), 100), at: Date.parse(m[1] ?? '') }))
    .filter(x => Number.isFinite(x.at))
    .map(x => ({ date: x.date, what: x.what, daysLeft: Math.ceil((x.at - now) / DAY) }))
    .filter(x => x.daysLeft <= warnDays)

// ---------- HANDOFF document ----------

export type HandoffMeta = { date: string; author: string; commit: string }

const HANDOFF_META = /<!--\s*handoff\s*[:|]\s*([^|]*?)\s*\|\s*by:\s*([^|]*?)\s*\|\s*commit:\s*([^\s|]*)\s*-->/i
const AUTO_BLOCK = /<!-- auto:start -->[\s\S]*?<!-- auto:end -->\n?/

export const parseHandoffMeta = (md: string): HandoffMeta | null => {
  const m = HANDOFF_META.exec(md)
  return m ? { date: m[1] ?? '', author: m[2] ?? '', commit: m[3] ?? '' } : null
}

export const handoffHeader = (m: HandoffMeta): string =>
  `<!-- handoff: ${m.date} | by: ${m.author} | commit: ${m.commit || '-'} -->`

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

// Keep in sync with SECRET_PATTERNS/redact in mods/reflect/hooks/reflectLib.ts (mods cannot import from each other).
const SECRET_PATTERNS: readonly RegExp[] = [
  /(api[_-]?key|token|secret|password)\s*[:=]\s*\S+/gi,
  /\b[A-Za-z0-9_\-]{32,}\b/g,
  /\b(sk|pk|ghp|gho|xox[abp])[-_][A-Za-z0-9_\-]{8,}/g,
]

/** Best-effort scrub before anything from the conversation lands in a repo file. */
export const redact = (text: string): string =>
  SECRET_PATTERNS.reduce((t, re) => t.replace(re, '‹redacted›'), text)

export type GitFacts = { head: string; log: string[]; dirty: number; diffStat: string }

export const renderHandoffDoc = (p: { at: number; author: string; summary: string; git: GitFacts }): string => {
  const body = p.summary.includes('## ') ? p.summary.trim() : `## Now\n${p.summary.trim()}`
  const gitLines = [
    '## Git (from the tool, not the model)',
    ...p.git.log.map(l => `- ${l}`),
    `- Working tree: ${p.git.dirty ? plural(p.git.dirty, 'changed file') : 'clean'}${p.git.diffStat ? ` (${p.git.diffStat})` : ''}`,
  ]
  return [
    handoffHeader({ date: stamp(p.at), author: p.author, commit: p.git.head }),
    '# Handoff note',
    '<!-- Overwritten by /handoff; if you edit it by hand, set "by: user". Max 40 lines. History is in git log, decisions in DECISIONS.md. -->',
    '',
    redact(body),
    '',
    ...gitLines,
    '',
  ].join('\n')
}

/**
 * The machine-written "last session" block quotes the user's requests, so it lives in
 * the git dir (never committable), not in docs/HANDOFF.md.
 */
export const AUTO_FILE = 'armada-handoff-auto.md'

const AUTO_STAMP = /## Last session \(automatic · (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/

export const renderAutoBlock = (p: { at: number; reason: string; prompts: string[]; head: string; dirty: number; session?: string }): string => {
  const asks = p.prompts.slice(-AUTO_PROMPTS).map(t => `"${clip(redact(t), 100)}"`).join(', ')
  return [
    '<!-- auto:start -->',
    ...(p.session ? [`<!-- session: ${p.session} -->`] : []),
    `## Last session (automatic · ${stamp(p.at)} · ${p.reason})`,
    `- Requests: ${asks || '—'}`,
    `- Git: ${p.head || '?'} · ${p.dirty ? plural(p.dirty, 'changed file') : 'clean'}`,
    '- Note: not a model summary; these requests did not go into /handoff.',
    '<!-- auto:end -->',
    '',
  ].join('\n')
}

export const hasAutoBlock = (md: string): boolean => AUTO_BLOCK.test(md)

export const AUTO_KEEP = 3

const autoBlocks = (md: string): string[] => md.match(new RegExp(AUTO_BLOCK.source, 'g')) ?? []

/** Sidecar shared by parallel sessions: this session's block replaces its older one; the last AUTO_KEEP stay. */
export const appendAutoBlock = (existing: string | null, block: string, session: string): string => {
  const mine = `<!-- session: ${session} -->`
  const others = autoBlocks(existing ?? '').filter(b => !session || !b.includes(mine))
  return [...others, block].slice(-AUTO_KEEP).map(b => b.replace(/\n?$/, '\n')).join('\n')
}

/** Removes a block older kit versions wrote into HANDOFF.md itself. */
export const stripAutoBlock = (md: string): string => `${md.replace(AUTO_BLOCK, '').replace(/\s+$/, '')}\n`

/** Session-start view: curated HANDOFF plus the auto block, unless /handoff was written after it. */
export const withAutoBlock = (handoff: string | null, auto: string | null): string | null => {
  const blocks = autoBlocks(auto ?? '').filter(b => AUTO_STAMP.test(b))
  if (blocks.length === 0) return handoff
  const meta = handoff ? parseHandoffMeta(handoff) : null
  const handoffAt = meta ? parseStamp(meta.date) : 0
  const newer = blocks.filter(b => parseStamp(AUTO_STAMP.exec(b)?.[1] ?? '') >= handoffAt).join('\n')
  if (!newer) return handoff
  return handoff ? `${handoff.replace(/\s+$/, '')}\n\n${newer}` : newer
}

// ---------- session context ----------

export type MemoryInput = {
  now: number
  handoff: string | null
  commitsSinceHandoff: number | null
  decisions: string | null
  canonical: string | null
  issues: readonly { number: number; title: string }[]
}

/** Drops headings whose body is empty or only "—" placeholders. */
const dropEmptySections = (md: string): string =>
  md
    .split(/^(?=#### )/m)
    .filter(part => !/^#### [^\n]*(?:\s|[-*—])*$/.test(part))
    .join('')

const cleanHandoff = (md: string): string =>
  dropEmptySections(stripComments(md).replace(/^# .*$/m, '').replace(/^#{1,3} /gm, '#### '))
    .replace(/\n{3,}/g, '\n\n')
    .trim()

const handoffSection = (m: MemoryInput): string[] => {
  if (!m.handoff) return []
  const body = cleanHandoff(m.handoff)
  if (!body) return []
  const meta = parseHandoffMeta(m.handoff)
  const age = meta ? Math.floor((m.now - parseStamp(meta.date)) / DAY) : null
  const since = m.commitsSinceHandoff
  const facts = [meta?.date, meta ? `by ${meta.author}` : null, since === null ? null : `${plural(since, 'commit')} ago`]
  const isStale = (age !== null && age >= STALE_HANDOFF_DAYS) || (since !== null && since >= STALE_HANDOFF_COMMITS)
  return [
    `### Handoff (${facts.filter(Boolean).join(' · ') || 'no date'})`,
    ...(isStale ? [`⚠ Handoff is stale (${age ?? '?'} days, ${since ?? '?'} commits): trust only its direction, check git log first.`] : []),
    body.length > HANDOFF_BUDGET ? `${body.slice(0, HANDOFF_BUDGET)}…` : body,
  ]
}

const decisionSection = (md: string | null): string[] => {
  if (!md) return []
  const d = parseDecisions(md)
  if (d.active.length === 0) return []
  const shown = d.active.slice(-DECISION_LIMIT)
  const hidden = d.active.length - shown.length
  return [
    `### Active decisions (${d.active.length})`,
    ...(d.hasStatus ? [] : ['⚠ The decision table has no status column: old rows may no longer be valid; ask when they conflict.']),
    ...shown.map(r => `- ${[r.id, r.date].filter(Boolean).join(' ')}: ${clip(r.text, DECISION_CHARS)}`),
    ...(hidden > 0 ? [`${plural(hidden, 'more active decision')}, read the file: ${DOCS.decisions}`] : []),
  ]
}

const canonicalSection = (md: string | null, now: number): string[] => {
  if (!md) return []
  const paths = parseCanonical(md)
  const expiring = expiringItems(md, now)
  if (paths.length === 0 && expiring.length === 0) return []
  return [
    '### Canonical paths (the only valid source; if it is not here, ask)',
    ...paths.map(c => `- ${c.asset}: ${c.path}${c.note ? ` (${clip(c.note, 60)})` : ''}`),
    ...expiring.map(x => `⚠ Expiring: ${x.date} ${x.what} — ${x.daysLeft < 0 ? 'EXPIRED' : `${plural(x.daysLeft, 'day')} left`}`),
  ]
}

const issueSection = (issues: MemoryInput['issues']): string[] =>
  issues.length === 0
    ? []
    : [`### Open issues (${issues.length})`, ...issues.slice(0, ISSUE_LIMIT).map(i => `- #${i.number} ${clip(i.title, 90)}`)]

const MEMORY_INTRO = [
  '## Project memory (read from docs/ at session start)',
  'If code and git contradict these notes, the code wins; ask about the conflict in one line and record it in DECISIONS.md. Files under `_archive/` or marked `status: archived` are not valid.',
]

export const buildMemoryContext = (m: MemoryInput): string | null => {
  const parts = [
    { text: handoffSection(m).join('\n'), cut: true },
    { text: decisionSection(m.decisions).join('\n'), cut: true },
    // Canonical paths and expiry warnings are never cut: they are the rules the session must not miss.
    { text: canonicalSection(m.canonical, m.now).join('\n'), cut: false },
    { text: issueSection(m.issues).join('\n'), cut: true },
  ].filter(p => p.text)
  if (parts.length === 0) return null
  const join = (texts: string[]) => [...MEMORY_INTRO, ...texts].join('\n\n')
  let over = join(parts.map(p => p.text)).length - MEMORY_CAP
  // Over the cap: shorten issues, then decisions, then handoff, each from its end.
  const texts = parts.map(p => p.text)
  for (let i = parts.length - 1; i >= 0 && over > 0; i -= 1) {
    if (!parts[i]?.cut) continue
    const t = texts[i] ?? ''
    const keep = Math.max(0, t.length - over - 1)
    const cut = `${t.slice(0, keep)}…`
    texts[i] = cut
    over -= t.length - cut.length
  }
  return join(texts)
}

export const HANDOFF_SYSTEM = [
  'You are updating the handoff note of a software project. Write in the language the user writes in; keep the headings exactly as given here.',
  'Output only these six headings, each with "## " and in this order: Direction, Now, Unfinished, Open questions, Open child sessions (id, task, status), Next step.',
  'Open child sessions: child sessions this session started that are not finished or not archived; each as "- local_… · task · status". If there are none, "—".',
  'At most 25 lines in total, short bullets. Write "—" under an empty heading.',
  'If the direction did not change in this session, keep it word for word from the previous note; if it did, start with "Direction changed:".',
  'Open questions are only questions the user asked or that were left unanswered; do not invent any.',
  'Do not invent file paths, commands or numbers; if you are not sure, leave it out. Do not add git facts. Do not write keys, passwords or tokens.',
  'If the session held no real work (code, decision, plan, question), write no headings, only EMPTY.',
].join(' ')

/** The model's answer when a session held no real work; nothing is written then. */
export const HANDOFF_EMPTY = 'EMPTY'

export const isEmptyHandoff = (text: string): boolean =>
  text.trim().replace(/[.\s]+$/, '').toUpperCase() === HANDOFF_EMPTY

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

export const handoffPrompt = (previous: string | null, transcript: string): string =>
  [
    'Previous handoff note:',
    previous ? clip(stripComments(previous), 3_000) : '(none)',
    '',
    'Last messages of this session:',
    transcript || '(empty session)',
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
