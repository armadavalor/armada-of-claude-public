// User habits → rule-based suggestions. Pure: no engine ($) access, no model calls.
import type { Apply, QuotaRow, RuleId, Suggestion } from '../types'

export type { Apply, RuleId, Suggestion }

const DAY_MS = 86_400_000
const WEEK_MS = 7 * DAY_MS
/** Session records older than this are pruned; every rule looks back at most this far. */
export const RETENTION_MS = 14 * DAY_MS
export const SNOOZE_MS = 14 * DAY_MS
export const HABIT_PREFIX = 'habit:'
/** Above this live-context fill a session counts as "big" and the context warning fires. */
export const BIG_SESSION_TOKENS = 150_000
const BIG_SESSIONS_PER_WEEK = 3
const AUTOCOMPACTS_PER_WEEK = 2
/** CLAUDE.md tempo rule: used above tempo + this is FREN. */
const FREN_MARGIN = 10
const WEEKLY_LABEL = 'haftalık'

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

export type Prefs = { readonly contextWarn: boolean }
export const DEFAULT_PREFS: Prefs = { contextWarn: false }

export type Snooze = { readonly until: number; readonly how: 'gec' | 'uygula' }
export type Snoozes = Readonly<Partial<Record<RuleId, Snooze>>>
/** `off`: the tempo switch (<config>/armada/tempo-kapali) is set, so nothing reads as FREN. */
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

/** Tempo floor: one day's share (1/7), so the first hours of the week never read as FREN. */
const TEMPO_FLOOR = 100 / 7

/**
 * 7-day used % vs. how far into the window we are (tempo), from the Claude quota row.
 * Dört kopya: eş tut — kit/statusline-pace.ps1, kit/mods/kovan/hooks/kovanLib.ts (tempoPct), kit/mods/cache-tax/hooks/cacheTaxLib.ts (tempoPct).
 * Dördü de tempo düğmesine (bayrak `<config>/armada/tempo-kapali`) uyar: kapalıyken FREN yok.
 */
export function weeklyTempo(quotas: readonly QuotaRow[], now: number, off = false): Tempo | null {
  const w = quotas.find(q => q.provider === 'Claude')?.windows.find(x => x.label === WEEKLY_LABEL)
  if (!w || w.resetsAt === null) return null
  const elapsed = WEEK_MS - Math.max(0, w.resetsAt - now)
  const tempo = { used: Math.round(w.percentUsed), tempo: Math.round(Math.min(100, Math.max(TEMPO_FLOOR, (elapsed / WEEK_MS) * 100))) }
  return off ? { ...tempo, off } : tempo
}

export const tempoLabel = (t: Tempo): string =>
  t.off ? 'kapalı' : t.used > t.tempo + FREN_MARGIN ? 'FREN' : t.used > t.tempo ? 'dikkat' : 'normal'

type RuleInput = { readonly habits: readonly SessionHabit[]; readonly now: number; readonly prefs: Prefs; readonly tempo: Tempo | null }
type Rule = (i: RuleInput) => Suggestion | null

const within = (habits: readonly SessionHabit[], now: number, ms: number) => habits.filter(h => h.startedAt > now - ms)

const CONTEXT_WARN: Apply = { kind: 'pref', key: 'contextWarn', value: true }

const RULES: readonly Rule[] = [
  ({ tempo }) =>
    tempo && tempoLabel(tempo) === 'FREN'
      ? { id: 'fren', applyLabel: '/effort low', apply: { kind: 'fill', text: '/effort low' }, text: `7g kota %${tempo.used}, tempo %${tempo.tempo} (FREN): yeni paralel iş, /loop, /goal açma; büyük işi reset sonrasına bırakmayı düşün.` }
      : null,
  ({ habits, now, prefs }) => {
    const n = within(habits, now, WEEK_MS).filter(h => h.autoCompacts > 0).length
    return n >= AUTOCOMPACTS_PER_WEEK && !prefs.contextWarn
      ? { id: 'autocompact', applyLabel: '150k uyarısını aç', apply: CONTEXT_WARN, text: `Bu hafta ${n} oturum otomatik compact'a girdi: görev başına yeni oturum aç. Uygula: bağlam 150k'yı geçince bant uyarır.` }
      : null
  },
  ({ habits, now, prefs }) => {
    const n = within(habits, now, WEEK_MS).filter(h => h.peakTokens > BIG_SESSION_TOKENS).length
    return n >= BIG_SESSIONS_PER_WEEK && !prefs.contextWarn
      ? { id: 'clear-earlier', applyLabel: '150k uyarısını aç', apply: CONTEXT_WARN, text: `Bu hafta ${n} oturum 150k token'ı geçti: görev bitince daha erken /clear. Uygula: 150k'da bant uyarır.` }
      : null
  },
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

export const parsePrefs = (value: unknown): Prefs => {
  const v = (value ?? {}) as Partial<Prefs>
  return {
    contextWarn: typeof v.contextWarn === 'boolean' ? v.contextWarn : DEFAULT_PREFS.contextWarn,
  }
}

const WEEKDAYS = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt']
const SLOTS_SHOWN = 3
const COMMANDS_SHOWN = 5

/** /oneriler body: every firing suggestion, then the habit counters it reads. */
/** DENETİM K1/K2 for the last 7 days: average first-turn base and auto-compacts per session; null with no sessions. */
export function sessionMetricsLine(habits: readonly SessionHabit[], now: number): string | null {
  const week = within(habits, now, WEEK_MS)
  if (!week.length) return null
  const based = week.filter(h => h.firstTurnTokens > 0)
  const base = based.length ? `${Math.round(based.reduce((s, h) => s + h.firstTurnTokens, 0) / based.length / 1000)}k` : '—'
  const compacts = (week.reduce((s, h) => s + h.autoCompacts, 0) / week.length).toFixed(1)
  return `K1 ilk tur tabanı ort. ${base} · K2 oto-compact/oturum ${compacts} (7g, ${week.length} oturum)`
}

export function suggestionsText(input: RuleInput, snoozes: Snoozes): string {
  const all = allSuggestions(input, snoozes)
  const days = (z: Snooze) => Math.ceil((z.until - input.now) / DAY_MS)
  const list = all.length === 0
    ? ['- Şu an öneri yok.']
    : all.map(({ s, snooze }) => `- ${s.text}${snooze ? ` _(${snooze.how === 'gec' ? 'geçildi' : 'uygulandı'}, ${days(snooze)} gün sessiz)_` : ` → Uygula: \`${s.applyLabel}\``}`)
  const week = within(input.habits, input.now, WEEK_MS)
  const cmds = Object.entries(sumCommands(week)).sort((a, b) => b[1] - a[1]).slice(0, COMMANDS_SHOWN)
  const avgTurns = week.length ? (week.reduce((s, h) => s + h.turns, 0) / week.length).toFixed(1) : '0'
  const slots = slotCounters(week).slice(0, SLOTS_SHOWN)
    .map(s => `- ${WEEKDAYS[s.weekday]} ${String(s.hour).padStart(2, '0')}:00 — ${s.sessions} oturum, ort. ${s.avgTurns.toFixed(1)} tur${s.autoCompactSessions ? `, ${s.autoCompactSessions} oto-compact` : ''}`)
  return [
    '### Öneriler',
    ...list,
    '',
    '### Son 7 gün',
    `- ${week.length} oturum · ort. ${avgTurns} tur · ${week.filter(h => h.autoCompacts > 0).length} oto-compact · ${week.filter(h => h.peakTokens > BIG_SESSION_TOKENS).length} oturum >150k`,
    `- Komutlar: ${cmds.length ? cmds.map(([n, c]) => `/${n}×${c}`).join(' ') : 'yok'}`,
    ...slots,
  ].join('\n')
}
