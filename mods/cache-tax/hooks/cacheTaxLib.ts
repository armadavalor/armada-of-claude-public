/**
 * Prompt-cache TTL: 60 min; it drops to 5 min while on usage overage.
 * shortcut: the mod API ($.session.usage) gives no overage signal, so the TTL is fixed at 60 min; switch to 5 min once there is one.
 */
export const CACHE_TTL_MS = 60 * 60_000
export const MIN_CONTEXT_TOKENS = 40_000
/** A message sent again within this time after the warning passes. */
export const RESUBMIT_GRACE_MS = 2 * 60_000
const MS_PER_MIN = 60_000
const TOKENS_PER_K = 1000

export type CacheBand = { text: string; tone: 'dim' | 'warning' }

/** Time left before the cache goes cold (ms); null (unknown) without a last turn. */
export const cacheRemainingMs = (lastTurnAt: number, now: number): number | null =>
  lastTurnAt > 0 ? CACHE_TTL_MS - (now - lastTurnAt) : null

export const isCacheCold = (lastTurnAt: number, now: number): boolean => {
  const left = cacheRemainingMs(lastTurnAt, now)
  return left !== null && left <= 0
}

export const kiloTokens = (tokens: number): string => `${Math.round(tokens / TOKENS_PER_K)}k`

export const cacheBand = (lastTurnAt: number, now: number, tokens: number): CacheBand | null => {
  if (tokens < MIN_CONTEXT_TOKENS) return null
  const left = cacheRemainingMs(lastTurnAt, now)
  if (left === null) return null
  if (left <= 0) return { text: `cache COLD · the next message re-reads ~${kiloTokens(tokens)} tokens`, tone: 'warning' }
  return { text: `cache warm · ~${Math.max(1, Math.ceil(left / MS_PER_MIN))} min left`, tone: 'dim' }
}

export type SubmitFacts = { text: string; lastTurnAt: number; now: number; tokens: number; warnedAt: number }

/** The hive mod's autonomous prompts; blocking them would leave overnight work half done. */
const AUTONOMOUS_PROMPT = /^hive:/

/** Cold cache + large context + first try = block. Slash commands, hive prompts and a resend pass. */
export const shouldBlockSubmit = (f: SubmitFacts): boolean => {
  const text = f.text.trimStart()
  if (text.startsWith('/') || AUTONOMOUS_PROMPT.test(text)) return false
  if (f.tokens < MIN_CONTEXT_TOKENS || !isCacheCold(f.lastTurnAt, f.now)) return false
  return !(f.warnedAt > 0 && f.now - f.warnedAt < RESUBMIT_GRACE_MS)
}

/** Prompt origins that are not a person typing: nobody would resend a dropped one and the session would hang. */
const AUTOMATED_ORIGINS: ReadonlySet<string> = new Set([
  'plugin', 'task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'projects-relay',
  'channel', 'coordinator', 'observer', 'observer-activity', 'auto-continuation', 'slack-ping',
])

/** An automated origin or the app's system wrapper (`<system-reminder>`, `<side-sessions-event>`): never blocked. */
export const isAutomatedPrompt = (kind: string | undefined, text: string): boolean =>
  (kind !== undefined && AUTOMATED_ORIGINS.has(kind)) || text.trimStart().startsWith('<')

export const blockMessage = (tokens: number): string =>
  `The prompt cache has gone cold: this message re-reads ~${kiloTokens(tokens)} tokens. ` +
  'If the task is done, use /clear or start a new session; to continue, send the same message again (it passes within 2 min).'

/** Keep warm: a short refresh turn is sent this long before the TTL runs out. */
export const KEEP_WARM_LEAD_MS = 5 * 60_000
/** At most this many automatic refreshes in a row (~3 hours); then keep warm turns itself off. */
export const MAX_WARM_PINGS = 3
export const WARM_PING_TEXT = "[cache-warming] Automatic cache refresh; use no tools, reply only 'ok'."

/** A `$.session.usage().rateLimits` row (the same source hive uses). */
export type RateLimit = { kind: string; percentUsed: number; resetsAt?: string }

const WEEK_MS = 7 * 24 * 60 * MS_PER_MIN
/** Tempo rule (CLAUDE.md): no big work with 5h at this percentage; weekly use above tempo + BRAKE_MARGIN is BRAKE. */
export const FIVE_HOUR_LIMIT = 80
export const BRAKE_MARGIN = 10
export const TEMPO_FLOOR = 100 / 7

/**
 * Elapsed percentage of the weekly window, TEMPO_FLOOR..100.
 * Four copies, keep them in sync: this one, statusline-pace.ps1, mods/hive/hooks/hiveLib.ts (tempoPct), mods/armada/hooks/habits.ts (weeklyTempo).
 * All four obey the tempo switch (flag file `<config>/armada/tempo-off`): no BRAKE while tempo is off.
 */
export const tempoPct = (now: number, weekResetsAt: number): number =>
  Math.max(TEMPO_FLOOR, ((WEEK_MS - Math.min(Math.max(weekResetsAt - now, 0), WEEK_MS)) / WEEK_MS) * 100)

/** 5h ≥ 80% or weekly BRAKE (BRAKE does not count while tempo is off): automatic refreshes must not burn quota. No reading does not count as tight. */
export const isQuotaTight = (limits: readonly RateLimit[], now: number, tempoOff = false): boolean => {
  const five = limits.find(l => l.kind === 'five_hour')
  if (five && five.percentUsed >= FIVE_HOUR_LIMIT) return true
  const week = limits.find(l => l.kind === 'seven_day')
  const resetsAt = week?.resetsAt ? Date.parse(week.resetsAt) : NaN
  return !tempoOff && week !== undefined && !Number.isNaN(resetsAt) && week.percentUsed > tempoPct(now, resetsAt) + BRAKE_MARGIN
}

export type WarmFacts = { keepWarm: boolean; lastTurnAt: number; now: number; pings: number; pingPending: boolean; rateLimits?: readonly RateLimit[]; tempoOff?: boolean }

/** Refresh when keep warm is on, no refresh is pending, the cap is not reached, the quota is not tight and the TTL is in its last 5 min. */
export const shouldPing = (f: WarmFacts): boolean => {
  if (!f.keepWarm || f.pingPending || f.pings >= MAX_WARM_PINGS) return false
  if (f.rateLimits && isQuotaTight(f.rateLimits, f.now, f.tempoOff)) return false
  const left = cacheRemainingMs(f.lastTurnAt, f.now)
  return left !== null && left > 0 && left <= KEEP_WARM_LEAD_MS
}

/** State pill text next to the fixed "Keep warm:" label. */
export const warmLabel = (keepWarm: boolean, pings: number): string =>
  keepWarm ? `on${pings > 0 ? ` (${pings}/${MAX_WARM_PINGS})` : ''}` : 'off'
