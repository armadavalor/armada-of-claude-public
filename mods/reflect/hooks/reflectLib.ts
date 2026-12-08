/** Düzeltme ifadeleri (TR + EN). Sözcük sınırı Unicode'a duyarlı: "hayırlı" "hayır" sayılmaz. */
export const CORRECTION_PHRASES: readonly string[] = [
  'hayır', 'yanlış', 'öyle değil', 'böyle olmaz', 'bunu yapma', 'yapmasaydın', 'keşke', 'olmamış',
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
/** Türkçe büyük harf (I -> ı, İ -> i); İngilizce için ayrıca düz toLowerCase denenir. */
const trLower = (s: string) => s.replace(/I/g, 'ı').replace(/İ/g, 'i').toLowerCase()

/** Uygulamanın prompt'a eklediği `<tag>…</tag>` blokları (system-reminder, side-sessions-event …). */
const INJECTED_BLOCK_RE = /<([a-z][\w-]*)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi
/** Düzeltme mesajın başında olur; uzun mesajın gövdesindeki "yanlış" düzeltme değildir. */
export const CORRECTION_HEAD_CHARS = 120

export const isCorrection = (text: string): boolean => {
  const t = unifyApostrophe(text.replace(INJECTED_BLOCK_RE, ' ')).trim().slice(0, CORRECTION_HEAD_CHARS)
  const forms = [t, trLower(t)]
  return CORRECTION_RES.some(re => forms.some(f => re.test(f)))
}

export const singleLine = (text: string, max = LESSON_MAX_CHARS): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`
}

// Eş tut: mods/armada/hooks/memory.ts SECRET_PATTERNS/redact (modlar arası import yok).
const SECRET_PATTERNS: readonly RegExp[] = [
  /(api[_-]?key|token|secret|password|parola|şifre|sifre)\s*[:=]\s*\S+/gi,
  /\b[A-Za-z0-9_\-]{32,}\b/g,
  /\b(sk|pk|ghp|gho|xox[abp])[-_][A-Za-z0-9_\-]{8,}/g,
]

/** Best-effort scrub: DERSLER.md commit'lenir, sohbetten gelen sır oraya düşmesin. */
export const redact = (text: string): string =>
  SECRET_PATTERNS.reduce((t, re) => t.replace(re, '‹gizli›'), text)

const ARROW_RE = /\s*(?:→|->)\s*/

/** DERSLER.md şablon biçimi: `- YYYY-MM-DD | DERS | ne oldu → ne yapılır`. Ok yoksa olay "kullanıcı düzeltti". */
export const lessonLine = (date: string, text: string): string => {
  const flat = singleLine(redact(text))
  const body = ARROW_RE.test(flat) ? flat.replace(ARROW_RE, ' → ') : `kullanıcı düzeltti → ${flat}`
  return `- ${date} | DERS | ${singleLine(body)}`
}

/** `git worktree list --porcelain` çıktısının ilk kaydı ana çalışma ağacıdır. */
export const mainWorktree = (porcelain: string): string | null =>
  /^worktree (.+)$/m.exec(porcelain)?.[1]?.trim() || null

/** Yorum bloklarındaki biçim örneklerini atlayıp kayıtlı ders metinlerini döndürür. */
export const parseLessons = (content: string): string[] =>
  content
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/\r?\n/)
    .map(l => /^-\s+\d{4}-\d{2}-\d{2}\s*(?:\|\s*[A-ZÇĞİÖŞÜ-]+\s*\|)?\s*:?\s*(.+)$/u.exec(l)?.[1]?.trim() ?? '')
    .filter(Boolean)

export const tokenize = (text: string): Set<string> =>
  new Set(trLower(text).split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= MIN_TOKEN_CHARS))

/** Örtüşme katsayısı: |A∩B| / min(|A|,|B|). Çok kısa metinlerde 0 (yanlış eşleşme olmasın). */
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
