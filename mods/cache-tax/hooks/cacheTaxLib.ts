/**
 * Prompt-cache TTL. 60 dk; kullanım aşımı (overage) altında 5 dk'ya düşer.
 * shortcut: mod API'si ($.session.usage) overage sinyali vermiyor, TTL sabit 60 dk; sinyal gelince 5 dk'ya bağla.
 */
export const CACHE_TTL_MS = 60 * 60_000
export const MIN_CONTEXT_TOKENS = 40_000
/** Uyarıdan sonra bu süre içinde tekrar gönderilen mesaj geçer. */
export const RESUBMIT_GRACE_MS = 2 * 60_000
const MS_PER_MIN = 60_000
const TOKENS_PER_K = 1000

export type CacheBand = { text: string; tone: 'dim' | 'warning' }

/** Kalan sıcaklık süresi (ms); son tur yoksa null (bilinmiyor). */
export const cacheRemainingMs = (lastTurnAt: number, now: number): number | null =>
  lastTurnAt > 0 ? CACHE_TTL_MS - (now - lastTurnAt) : null

export const isCacheCold = (lastTurnAt: number, now: number): boolean => {
  const left = cacheRemainingMs(lastTurnAt, now)
  return left !== null && left <= 0
}

export const kiloTokens = (tokens: number): string => `${Math.round(tokens / TOKENS_PER_K)} bin`

export const cacheBand = (lastTurnAt: number, now: number, tokens: number): CacheBand | null => {
  if (tokens < MIN_CONTEXT_TOKENS) return null
  const left = cacheRemainingMs(lastTurnAt, now)
  if (left === null) return null
  if (left <= 0) return { text: `cache SOĞUK · sonraki mesaj ~${kiloTokens(tokens)} token yeniden okur`, tone: 'warning' }
  return { text: `cache sıcak · ~${Math.max(1, Math.ceil(left / MS_PER_MIN))}dk kaldı`, tone: 'dim' }
}

export type SubmitFacts = { text: string; lastTurnAt: number; now: number; tokens: number; warnedAt: number }

/** Kovan modunun otonom istemleri; engellenirse gece işi yarıda kalır. */
const OTONOM_ISTEM = /^kovan:/

/** Soğuk cache + büyük bağlam + ilk deneme = engelle. Slash komutu, kovan istemi ve tekrar gönderim geçer. */
export const shouldBlockSubmit = (f: SubmitFacts): boolean => {
  const text = f.text.trimStart()
  if (text.startsWith('/') || OTONOM_ISTEM.test(text)) return false
  if (f.tokens < MIN_CONTEXT_TOKENS || !isCacheCold(f.lastTurnAt, f.now)) return false
  return !(f.warnedAt > 0 && f.now - f.warnedAt < RESUBMIT_GRACE_MS)
}

/** Kişinin elinden çıkmayan istem kaynakları: düşürülürse kimse yeniden göndermez, oturum takılır. */
const AUTOMATED_ORIGINS: ReadonlySet<string> = new Set([
  'plugin', 'task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'projects-relay',
  'channel', 'coordinator', 'observer', 'observer-activity', 'auto-continuation', 'slack-ping',
])

/** Otomatik kaynak ya da uygulamanın sistem sarmalı (`<system-reminder>`, `<side-sessions-event>`): engellenmez. */
export const isAutomatedPrompt = (kind: string | undefined, text: string): boolean =>
  (kind !== undefined && AUTOMATED_ORIGINS.has(kind)) || text.trimStart().startsWith('<')

export const blockMessage = (tokens: number): string =>
  `Prompt cache soğudu: bu mesaj ~${kiloTokens(tokens)} token'ı yeniden okutur. ` +
  'Görev bittiyse /clear ya da yeni oturum aç; devam etmek için aynı mesajı tekrar gönder (2 dk içinde geçer).'

/** Sıcak tut: TTL dolmadan bu kadar önce kısa bir tazeleme turu gönderilir. */
export const KEEP_WARM_LEAD_MS = 5 * 60_000
/** Üst üste en çok bu kadar otomatik tazeleme (~3 saat); sonra sıcak tut kendiliğinden kapanır. */
export const MAX_WARM_PINGS = 3
export const WARM_PING_TEXT = "[cache-ısıtma] Otomatik cache tazeleme; araç kullanma, yalnız 'ok' yaz."

/** `$.session.usage().rateLimits` satırı (kovan'la aynı kaynak). */
export type RateLimit = { kind: string; percentUsed: number; resetsAt?: string }

const WEEK_MS = 7 * 24 * 60 * MS_PER_MIN
/** Tempo kuralı (CLAUDE.md): 5h bu yüzdede büyük iş yok; haftalık tempo + FREN_PAYI üstü FREN. */
export const FIVE_HOUR_LIMIT = 80
export const FREN_PAYI = 10
export const TEMPO_TABAN = 100 / 7

/**
 * Haftalık pencerenin geçen yüzdesi, TEMPO_TABAN..100.
 * Dört kopya: eş tut — kit/statusline-pace.ps1, kit/mods/kovan/hooks/kovanLib.ts (tempoPct), kit/mods/armada/hooks/habits.ts (weeklyTempo).
 * Dördü de tempo düğmesine (bayrak `<config>/armada/tempo-kapali`) uyar: kapalıyken FREN yok.
 */
export const tempoPct = (now: number, weekResetsAt: number): number =>
  Math.max(TEMPO_TABAN, ((WEEK_MS - Math.min(Math.max(weekResetsAt - now, 0), WEEK_MS)) / WEEK_MS) * 100)

/** 5h ≥ %80 ya da haftalık FREN (tempo düğmesi kapalıysa FREN sayılmaz): otomatik tazeleme kota yakmasın. Ölçüm yoksa dar sayılmaz. */
export const isQuotaTight = (limits: readonly RateLimit[], now: number, tempoOff = false): boolean => {
  const five = limits.find(l => l.kind === 'five_hour')
  if (five && five.percentUsed >= FIVE_HOUR_LIMIT) return true
  const week = limits.find(l => l.kind === 'seven_day')
  const resetsAt = week?.resetsAt ? Date.parse(week.resetsAt) : NaN
  return !tempoOff && week !== undefined && !Number.isNaN(resetsAt) && week.percentUsed > tempoPct(now, resetsAt) + FREN_PAYI
}

export type WarmFacts = { keepWarm: boolean; lastTurnAt: number; now: number; pings: number; pingPending: boolean; rateLimits?: readonly RateLimit[]; tempoOff?: boolean }

/** Sıcak tut açık, bekleyen tazeleme yok, sınır aşılmadı, kota dar değil ve TTL'nin son 5 dk'sına girildiyse tazele. */
export const shouldPing = (f: WarmFacts): boolean => {
  if (!f.keepWarm || f.pingPending || f.pings >= MAX_WARM_PINGS) return false
  if (f.rateLimits && isQuotaTight(f.rateLimits, f.now, f.tempoOff)) return false
  const left = cacheRemainingMs(f.lastTurnAt, f.now)
  return left !== null && left > 0 && left <= KEEP_WARM_LEAD_MS
}

/** State pill text next to the fixed "Sıcak tut:" label. */
export const warmLabel = (keepWarm: boolean, pings: number): string =>
  keepWarm ? `açık${pings > 0 ? ` (${pings}/${MAX_WARM_PINGS})` : ''}` : 'kapalı'
