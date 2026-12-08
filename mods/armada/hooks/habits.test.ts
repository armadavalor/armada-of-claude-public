import { expect, test } from 'claude-code/testing'

import type { QuotaRow } from '../types'
import {
  BIG_SESSION_TOKENS, DEFAULT_PREFS, SNOOZE_MS, allSuggestions, newHabit, parseHabit,
  pickSuggestion, sessionMetricsLine, slotCounters, snoozeFor, suggestionsText, tempoLabel, weeklyTempo, withCommand, withTurn,
  type Prefs, type SessionHabit,
} from './habits'

const NOW = 1_800_000_000_000
const HOUR = 3_600_000
const DAY = 24 * HOUR

const habit = (i: number, patch: Partial<SessionHabit> = {}): SessionHabit =>
  ({ ...newHabit(`s${i}`, NOW - (i + 1) * HOUR), turns: 10, peakTokens: 60_000, model: 'claude-sonnet-5-5', ...patch })
const many = (n: number, patch: Partial<SessionHabit> = {}) => Array.from({ length: n }, (_, i) => habit(i, patch))
const input = (habits: SessionHabit[], prefs: Prefs = DEFAULT_PREFS, tempo: { used: number; tempo: number } | null = null) =>
  ({ habits, now: NOW, prefs, tempo })
const ids = (habits: SessionHabit[], prefs?: Prefs, tempo?: { used: number; tempo: number } | null) =>
  allSuggestions(input(habits, prefs, tempo), {}).map(x => x.s.id)

test('clear-earlier fires at 3 sessions over 150k this week, not at 2 or when older', async () => {
  expect(ids(many(3, { peakTokens: BIG_SESSION_TOKENS + 1 }))).toContain('clear-earlier')
  expect(ids(many(2, { peakTokens: BIG_SESSION_TOKENS + 1 }))).not.toContain('clear-earlier')
  expect(ids(many(3, { peakTokens: BIG_SESSION_TOKENS + 1, startedAt: NOW - 8 * DAY }))).not.toContain('clear-earlier')
  expect(ids(many(3, { peakTokens: BIG_SESSION_TOKENS + 1 }), { ...DEFAULT_PREFS, contextWarn: true })).not.toContain('clear-earlier')
})

test('autocompact fires at 2 sessions that auto-compacted', async () => {
  expect(ids(many(2, { autoCompacts: 1 }))).toContain('autocompact')
  expect(ids(many(1, { autoCompacts: 3 }))).not.toContain('autocompact')
})

test('tempo switch off: no FREN rule, label kapalı', async () => {
  const quotas: QuotaRow[] = [{ provider: 'Claude', windows: [{ label: 'haftalık', percentUsed: 90, resetsAt: NOW + 3.5 * DAY }], asOf: NOW, missing: null }]
  const on = weeklyTempo(quotas, NOW)
  const off = weeklyTempo(quotas, NOW, true)
  expect(on && tempoLabel(on)).toBe('FREN')
  expect(off && tempoLabel(off)).toBe('kapalı')
  expect(allSuggestions({ habits: [], now: NOW, prefs: DEFAULT_PREFS, tempo: on }, {}).map(x => x.s.id)).toContain('fren')
  expect(allSuggestions({ habits: [], now: NOW, prefs: DEFAULT_PREFS, tempo: off }, {})).toEqual([])
})

test('fren fires only above tempo + 10 and comes first', async () => {
  const hot = many(3, { peakTokens: BIG_SESSION_TOKENS + 1 })
  expect(ids(hot, DEFAULT_PREFS, { used: 61, tempo: 50 })[0]).toBe('fren')
  expect(ids(hot, DEFAULT_PREFS, { used: 60, tempo: 50 })).not.toContain('fren')
})

test('a snoozed rule is skipped for 14 days, then returns', async () => {
  const habits = many(3, { peakTokens: BIG_SESSION_TOKENS + 1, autoCompacts: 1 })
  expect(pickSuggestion(input(habits), {})?.id).toBe('autocompact')
  const snoozed = snoozeFor({}, 'autocompact', NOW, 'gec')
  expect(pickSuggestion(input(habits), snoozed)?.id).toBe('clear-earlier')
  expect(allSuggestions(input(habits), snoozed).find(x => x.s.id === 'autocompact')?.snooze?.how).toBe('gec')
  const shift = SNOOZE_MS + 1
  const later = { ...input(habits.map(h => ({ ...h, startedAt: h.startedAt + shift }))), now: NOW + shift }
  expect(pickSuggestion(later, snoozed)?.id).toBe('autocompact')
  expect(pickSuggestion(input([]), {})).toBeNull()
})

test('records update immutably and malformed store values are dropped', async () => {
  const h = newHabit('x', NOW)
  const h2 = withTurn(withCommand(withCommand(h, 'hub'), 'hub'), 4, 90_000, 'opus')
  expect(h.commands).toEqual({})
  expect(h2.commands.hub).toBe(2)
  expect(withTurn(h2, 2, 10_000, '').peakTokens).toBe(90_000)
  expect(parseHabit({ nope: 1 })).toBeNull()
  expect(parseHabit({ id: 'y', startedAt: NOW, turns: 'x' })?.turns).toBe(0)
})

test('K1/K2 line: first-turn base kept from turn 1, averaged over the week with compacts per session', async () => {
  const h = withTurn(withTurn(newHabit('k', NOW), 1, 104_000, 'opus'), 5, 180_000, 'opus')
  expect(h.firstTurnTokens).toBe(104_000)
  expect(parseHabit({ id: 'old', startedAt: NOW })?.firstTurnTokens).toBe(0)
  const week = [habit(0, { firstTurnTokens: 100_000, autoCompacts: 2 }), habit(1, { firstTurnTokens: 110_000 }), habit(2, { startedAt: NOW - 8 * DAY, autoCompacts: 9 })]
  expect(sessionMetricsLine(week, NOW)).toBe('K1 ilk tur tabanı ort. 105k · K2 oto-compact/oturum 1.0 (7g, 2 oturum)')
  expect(sessionMetricsLine([habit(0)], NOW)).toBe('K1 ilk tur tabanı ort. — · K2 oto-compact/oturum 0.0 (7g, 1 oturum)')
  expect(sessionMetricsLine([], NOW)).toBeNull()
})

test('slot counters group by weekday and hour', async () => {
  const slots = slotCounters([habit(0, { autoCompacts: 1, turns: 4 }), habit(0, { turns: 6 }), habit(5)])
  expect(slots[0]?.sessions).toBe(2)
  expect(slots[0]?.avgTurns).toBe(5)
  expect(slots[0]?.autoCompactSessions).toBe(1)
})

test('weekly tempo comes from the Claude weekly window', async () => {
  const quotas: QuotaRow[] = [{ provider: 'Claude', windows: [{ label: 'haftalık', percentUsed: 70, resetsAt: NOW + 3.5 * DAY }], asOf: NOW, missing: null }]
  expect(weeklyTempo(quotas, NOW)).toEqual({ used: 70, tempo: 50 })
})

test('/oneriler text lists snoozed suggestions and counters', async () => {
  const habits = many(3, { peakTokens: BIG_SESSION_TOKENS + 1, commands: { hub: 1 } })
  const text = suggestionsText(input(habits), snoozeFor({}, 'clear-earlier', NOW, 'uygula'))
  expect(text).toContain('uygulandı, 14 gün sessiz')
  expect(text).toContain('/hub×3')
  expect(suggestionsText(input([]), {})).toContain('Şu an öneri yok.')
})
