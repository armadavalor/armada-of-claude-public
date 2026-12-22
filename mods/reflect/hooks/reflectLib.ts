/** Correction phrases. Word boundaries are Unicode-aware: "wrongdoing" does not count as "wrong". */
export const CORRECTION_PHRASES: readonly string[] = [
  'no,', 'wrong', "don't", 'i wish', 'not like that',
]
export const LESSON_MAX_CHARS = 300
export const DUPLICATE_THRESHOLD = 0.6
const MIN_TOKENS_FOR_DUPLICATE = 3
const MIN_TOKEN_CHARS = 3

const WORD_BEFORE = '(?<![\\p{L}\\p{N}_])'
const WORD_AFTER = '(?![\\p{L}\\p{N}_])'
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const phraseRe = (p: string) => new RegExp(`${WORD_BEFORE}${escapeRe(p).replace(/ /g, '\\s+')}${WORD_AFTER}`, 'iu')
const CORRECTION_RES = CORRECTION_PHRASES.map(phraseRe)

const unifyApostrophe = (s: string) => s.replace(/[’‘`´]/g, "'")

/** `<tag>…</tag>` blocks the app adds to the prompt (system-reminder, side-sessions-event …). */
const INJECTED_BLOCK_RE = /<([a-z][\w-]*)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi
/** A correction comes at the start of a message; a "wrong" deep in a long one is not a correction. */
export const CORRECTION_HEAD_CHARS = 120

export const isCorrection = (text: string): boolean => {
  const t = unifyApostrophe(text.replace(INJECTED_BLOCK_RE, ' ')).trim().slice(0, CORRECTION_HEAD_CHARS)
  return CORRECTION_RES.some(re => re.test(t))
}

export const singleLine = (text: string, max = LESSON_MAX_CHARS): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`
}

// Keep in sync with SECRET_PATTERNS/redact in mods/armada/hooks/memory.ts (mods cannot import from each other).
const SECRET_PATTERNS: readonly RegExp[] = [
  /(api[_-]?key|token|secret|password)\s*[:=]\s*\S+/gi,
  /\b[A-Za-z0-9_\-]{32,}\b/g,
  /\b(sk|pk|ghp|gho|xox[abp])[-_][A-Za-z0-9_\-]{8,}/g,
]

/** Best-effort scrub: LESSONS.md gets committed, so secrets from the chat must not land there. */
export const redact = (text: string): string =>
  SECRET_PATTERNS.reduce((t, re) => t.replace(re, '‹redacted›'), text)

const ARROW_RE = /\s*(?:→|->)\s*/

/** LESSONS.md template format: `- YYYY-MM-DD | LESSON | what happened → what to do`. Without an arrow the event is "user corrected". */
export const lessonLine = (date: string, text: string): string => {
  const flat = singleLine(redact(text))
  const body = ARROW_RE.test(flat) ? flat.replace(ARROW_RE, ' → ') : `user corrected → ${flat}`
  return `- ${date} | LESSON | ${singleLine(body)}`
}

/** The first entry of `git worktree list --porcelain` is the main working tree. */
export const mainWorktree = (porcelain: string): string | null =>
  /^worktree (.+)$/m.exec(porcelain)?.[1]?.trim() || null

/** Returns the texts of the saved lessons, skipping the format examples inside comments. */
export const parseLessons = (content: string): string[] =>
  content
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/\r?\n/)
    .map(l => /^-\s+\d{4}-\d{2}-\d{2}\s*(?:\|\s*[A-Z-]+\s*\|)?\s*:?\s*(.+)$/u.exec(l)?.[1]?.trim() ?? '')
    .filter(Boolean)

export const tokenize = (text: string): Set<string> =>
  new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= MIN_TOKEN_CHARS))

/** Overlap coefficient: |A∩B| / min(|A|,|B|). 0 for very short texts, to avoid false matches. */
export const tokenOverlap = (a: string, b: string): number => {
  const ta = tokenize(a)
  const tb = tokenize(b)
  const smaller = Math.min(ta.size, tb.size)
  if (smaller < MIN_TOKENS_FOR_DUPLICATE) return 0
  let shared = 0
  for (const w of ta) if (tb.has(w)) shared += 1
  return shared / smaller
}

export const findDuplicate = (lessons: readonly string[], candidate: string, threshold = DUPLICATE_THRESHOLD): string | null =>
  lessons.find(l => tokenOverlap(l, candidate) >= threshold) ?? null

export const todayIso = (now: number): string => new Date(now).toISOString().slice(0, 10)
