// User habits → rule-based suggestions. Pure: no engine ($) access, no model calls.
import type { QuotaRow, RuleId, Suggestion } from '../types'
import { plural } from './lib'

export type { RuleId, Suggestion }

const DAY_MS = 86_400_000
const WEEK_MS = 7 * DAY_MS
/** Session records older than this are pruned; every rule looks back at most this far. */
export const RETENTION_MS = 14 * DAY_MS
export const SNOOZE_MS = 14 * DAY_MS
export const HABIT_PREFIX = 'habit:'
/** Above this live-context fill a session counts as "big" in the /suggestions counters. */
export const BIG_SESSION_TOKENS = 150_000
/** CLAUDE.md tempo rule: used above tempo + this is BRAKE. */
const BRAKE_MARGIN = 10
const WEEKLY_LABEL = 'weekly'

export type SessionHabit = {
  readonly id: string
  readonly startedAt: number
  readonly turns: number
  readonly peakTokens: number
  /** Live context after the first counted turn: the session's base (K1). */
  readonly firstTurnTokens: number
  readonly autoCompacts: number
  readonly model: string
  readonly commands: Readonly<Record<string, number>>
}

export type Snooze = { readonly until: number; readonly how: 'skip' | 'apply' }
export type Snoozes = Readonly<Partial<Record<RuleId, Snooze>>>
/** `off`: the tempo switch (<config>/armada/tempo-off) is set, so nothing reads as BRAKE. */
export type Tempo = { readonly used: number; readonly tempo: number; readonly off?: boolean }

export const newHabit = (id: string, startedAt: number): SessionHabit =>
  ({ id, startedAt, turns: 0, peakTokens: 0, firstTurnTokens: 0, autoCompacts: 0, model: '', commands: {} })

export const withCommand = (h: SessionHabit, name: string): SessionHabit =>
  ({ ...h, commands: { ...h.commands, [name]: (h.commands[name] ?? 0) + 1 } })

export const withTurn = (h: SessionHabit, turns: number, tokens: number, model: string): SessionHabit =>
  ({ ...h, turns: Math.max(h.turns, turns), peakTokens: Math.max(h.peakTokens, tokens), firstTurnTokens: h.firstTurnTokens || tokens, model: model || h.model })

/** Store value → record, or null for anything malformed (the store outlives code versions). */
export function parseHabit(value: unknown): SessionHabit | null {
  const v = value as Partial<SessionHabit> | null
  if (!v || typeof v.id !== 'string' || typeof v.startedAt !== 'number') return null
  const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 0)
  return {
    id: v.id,
    startedAt: v.startedAt,
    turns: num(v.turns),
    peakTokens: num(v.peakTokens),
    firstTurnTokens: num(v.firstTurnTokens),
    autoCompacts: num(v.autoCompacts),
    model: typeof v.model === 'string' ? v.model : '',
    commands: v.commands && typeof v.commands === 'object' ? v.commands : {},
  }
}

/** Local calendar day, the once-a-day suggestion key. */
export const dayKey = (at: number): string => {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export type Slot = { readonly weekday: number; readonly hour: number; readonly sessions: number; readonly avgTurns: number; readonly autoCompactSessions: number; readonly commands: Readonly<Record<string, number>> }

/** Counters per local weekday (0 = Sunday) and hour, busiest first. */
export function slotCounters(habits: readonly SessionHabit[]): Slot[] {
  const cells = new Map<string, { weekday: number; hour: number; hs: SessionHabit[] }>()
  for (const h of habits) {
    const d = new Date(h.startedAt)
    const key = `${d.getDay()}-${d.getHours()}`
    const cell = cells.get(key)
    cells.set(key, { weekday: d.getDay(), hour: d.getHours(), hs: [...(cell?.hs ?? []), h] })
  }
  return [...cells.values()]
    .map(({ weekday, hour, hs }) => {
      return {
        weekday,
        hour,
        sessions: hs.length,
        avgTurns: hs.reduce((s, h) => s + h.turns, 0) / hs.length,
        autoCompactSessions: hs.filter(h => h.autoCompacts > 0).length,
        commands: sumCommands(hs),
      }
    })
    .sort((a, b) => b.sessions - a.sessions || a.weekday - b.weekday || a.hour - b.hour)
}

export const sumCommands = (habits: readonly SessionHabit[]): Record<string, number> =>
  habits.reduce<Record<string, number>>((acc, h) => {
    const next = { ...acc }
    for (const [name, n] of Object.entries(h.commands)) next[name] = (next[name] ?? 0) + n
    return next
  }, {})

/** Tempo floor: one day's share (1/7), so the first hours of the week never read as BRAKE. */
const TEMPO_FLOOR = 100 / 7

/** Even pace on a weekly window, 0-100: the share of the week already elapsed, never under the first day's share. */
export const tempoPct = (resetsAt: number, now: number): number => {
  const elapsed = WEEK_MS - Math.max(0, resetsAt - now)
  return Math.round(Math.min(100, Math.max(TEMPO_FLOOR, (elapsed / WEEK_MS) * 100)))
}

/**
 * 7-day used % vs. how far into the window we are (tempo), from the Claude quota row.
 * Four copies, keep them in sync: this one, statusline-pace.ps1, mods/hive/hooks/hiveLib.ts (tempoPct), mods/cache-tax/hooks/cacheTaxLib.ts (tempoPct).
 * All four obey the tempo switch (flag file `<config>/armada/tempo-off`): no BRAKE while tempo is off.
 */
export function weeklyTempo(quotas: readonly QuotaRow[], now: number, off = false): Tempo | null {
  const w = quotas.find(q => q.provider === 'Claude')?.windows.find(x => x.label === WEEKLY_LABEL)
  if (!w || w.resetsAt === null) return null
  const tempo = { used: Math.round(w.percentUsed), tempo: tempoPct(w.resetsAt, now) }
  return off ? { ...tempo, off } : tempo
}

export const tempoLabel = (t: Tempo): string =>
  t.off ? 'off' : t.used > t.tempo + BRAKE_MARGIN ? 'BRAKE' : t.used > t.tempo ? 'caution' : 'normal'

type RuleInput = { readonly habits: readonly SessionHabit[]; readonly now: number; readonly tempo: Tempo | null }
type Rule = (i: RuleInput) => Suggestion | null

const within = (habits: readonly SessionHabit[], now: number, ms: number) => habits.filter(h => h.startedAt > now - ms)

const RULES: readonly Rule[] = [
  ({ tempo }) =>
    tempo && tempoLabel(tempo) === 'BRAKE'
      ? { id: 'brake', applyLabel: '/effort low', fill: '/effort low', text: `7d quota ${tempo.used}%, tempo ${tempo.tempo}% (BRAKE): start no new parallel work, /loop or /goal; consider leaving big work until after the reset.` }
      : null,
]

/** Every rule that fires now, in priority order, with whether it is snoozed. */
export function allSuggestions(input: RuleInput, snoozes: Snoozes): { s: Suggestion; snooze: Snooze | null }[] {
  return RULES.map(r => r(input))
    .filter((s): s is Suggestion => s !== null)
    .map(s => {
      const z = snoozes[s.id]
      return { s, snooze: z && z.until > input.now ? z : null }
    })
}

/** The hub's one suggestion: the first firing rule that is not snoozed. */
export const pickSuggestion = (input: RuleInput, snoozes: Snoozes): Suggestion | null =>
  allSuggestions(input, snoozes).find(x => !x.snooze)?.s ?? null

export const snoozeFor = (snoozes: Snoozes, id: RuleId, now: number, how: Snooze['how']): Snoozes =>
  ({ ...snoozes, [id]: { until: now + SNOOZE_MS, how } })

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const SLOTS_SHOWN = 3
const COMMANDS_SHOWN = 5

/** /suggestions body: every firing suggestion, then the habit counters it reads. */
/** AUDIT K1/K2 for the last 7 days: average first-turn base and auto-compacts per session; null with no sessions. */
export function sessionMetricsLine(habits: readonly SessionHabit[], now: number): string | null {
  const week = within(habits, now, WEEK_MS)
  if (!week.length) return null
  const based = week.filter(h => h.firstTurnTokens > 0)
  const base = based.length ? `${Math.round(based.reduce((s, h) => s + h.firstTurnTokens, 0) / based.length / 1000)}k` : '—'
  const compacts = (week.reduce((s, h) => s + h.autoCompacts, 0) / week.length).toFixed(1)
  return `K1 first-turn base avg ${base} · K2 auto-compacts/session ${compacts} (7d, ${plural(week.length, 'session')})`
}

export function suggestionsText(input: RuleInput, snoozes: Snoozes): string {
  const all = allSuggestions(input, snoozes)
  const days = (z: Snooze) => Math.ceil((z.until - input.now) / DAY_MS)
  const list = all.length === 0
    ? ['- No suggestions right now.']
    : all.map(({ s, snooze }) => `- ${s.text}${snooze ? ` _(${snooze.how === 'skip' ? 'skipped' : 'applied'}, quiet for ${plural(days(snooze), 'day')})_` : ` → Apply: \`${s.applyLabel}\``}`)
  const week = within(input.habits, input.now, WEEK_MS)
  const cmds = Object.entries(sumCommands(week)).sort((a, b) => b[1] - a[1]).slice(0, COMMANDS_SHOWN)
  const avgTurns = week.length ? (week.reduce((s, h) => s + h.turns, 0) / week.length).toFixed(1) : '0'
  const slots = slotCounters(week).slice(0, SLOTS_SHOWN)
    .map(s => `- ${WEEKDAYS[s.weekday]} ${String(s.hour).padStart(2, '0')}:00 — ${plural(s.sessions, 'session')}, avg ${s.avgTurns.toFixed(1)} turns${s.autoCompactSessions ? `, ${s.autoCompactSessions} auto-compacted` : ''}`)
  return [
    '### Suggestions',
    ...list,
    '',
    '### Last 7 days',
    `- ${plural(week.length, 'session')} · avg ${avgTurns} turns · ${week.filter(h => h.autoCompacts > 0).length} auto-compacted · ${plural(week.filter(h => h.peakTokens > BIG_SESSION_TOKENS).length, 'session')} >150k`,
    `- Commands: ${cmds.length ? cmds.map(([n, c]) => `/${n}×${c}`).join(' ') : 'none'}`,
    ...slots,
  ].join('\n')
}
