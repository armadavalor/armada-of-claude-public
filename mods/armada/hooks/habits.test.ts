import { expect, test } from 'claude-code/testing'

import type { QuotaRow } from '../types'
import {
  BIG_SESSION_TOKENS, SNOOZE_MS, allSuggestions, newHabit, parseHabit,
  pickSuggestion, sessionMetricsLine, slotCounters, snoozeFor, suggestionsText, tempoLabel, tempoPct, weeklyTempo, withCommand, withTurn,
  type SessionHabit,
} from './habits'

const NOW = 1_800_000_000_000
const HOUR = 3_600_000
const DAY = 24 * HOUR

const habit = (i: number, patch: Partial<SessionHabit> = {}): SessionHabit =>
  ({ ...newHabit(`s${i}`, NOW - (i + 1) * HOUR), turns: 10, peakTokens: 60_000, model: 'claude-sonnet-5-5', ...patch })
const many = (n: number, patch: Partial<SessionHabit> = {}) => Array.from({ length: n }, (_, i) => habit(i, patch))
const input = (habits: SessionHabit[], tempo: { used: number; tempo: number } | null = null) =>
  ({ habits, now: NOW, tempo })
const ids = (tempo: { used: number; tempo: number }) =>
  allSuggestions(input([], tempo), {}).map(x => x.s.id)

test('tempo switch off: no BRAKE rule, label off', async () => {
  const quotas: QuotaRow[] = [{ provider: 'Claude', windows: [{ label: 'weekly', percentUsed: 90, resetsAt: NOW + 3.5 * DAY }], asOf: NOW, missing: null }]
  const on = weeklyTempo(quotas, NOW)
  const off = weeklyTempo(quotas, NOW, true)
  expect(on && tempoLabel(on)).toBe('BRAKE')
  expect(off && tempoLabel(off)).toBe('off')
  expect(allSuggestions({ habits: [], now: NOW, tempo: on }, {}).map(x => x.s.id)).toContain('brake')
  expect(allSuggestions({ habits: [], now: NOW, tempo: off }, {})).toEqual([])
})

test('brake fires only above tempo + 10', async () => {
  expect(ids({ used: 61, tempo: 50 })).toEqual(['brake'])
  expect(ids({ used: 60, tempo: 50 })).toEqual([])
})

test('big sessions and auto-compacts suggest nothing: the context warning is gone', async () => {
  const habits = many(5, { peakTokens: BIG_SESSION_TOKENS + 1, autoCompacts: 1 })
  expect(allSuggestions(input(habits), {})).toEqual([])
})

test('a snoozed rule is skipped for 14 days, then returns', async () => {
  const hot = input([], { used: 90, tempo: 50 })
  expect(pickSuggestion(hot, {})?.id).toBe('brake')
  const snoozed = snoozeFor({}, 'brake', NOW, 'skip')
  expect(pickSuggestion(hot, snoozed)).toBeNull()
  expect(allSuggestions(hot, snoozed)[0]?.snooze?.how).toBe('skip')
  expect(pickSuggestion({ ...hot, now: NOW + SNOOZE_MS + 1 }, snoozed)?.id).toBe('brake')
  expect(pickSuggestion(input([]), {})).toBeNull()
})

test('tempo never reads under one day of the week, so the first hours are not BRAKE', async () => {
  expect(tempoPct(NOW + 7 * DAY, NOW)).toBe(14)
  expect(tempoPct(NOW + 3.5 * DAY, NOW)).toBe(50)
  expect(tempoPct(NOW - DAY, NOW)).toBe(100)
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
  expect(sessionMetricsLine(week, NOW)).toBe('K1 first-turn base avg 105k · K2 auto-compacts/session 1.0 (7d, 2 sessions)')
  expect(sessionMetricsLine([habit(0)], NOW)).toBe('K1 first-turn base avg — · K2 auto-compacts/session 0.0 (7d, 1 session)')
  expect(sessionMetricsLine([], NOW)).toBeNull()
})

test('slot counters group by weekday and hour', async () => {
  const slots = slotCounters([habit(0, { autoCompacts: 1, turns: 4 }), habit(0, { turns: 6 }), habit(5)])
  expect(slots[0]?.sessions).toBe(2)
  expect(slots[0]?.avgTurns).toBe(5)
  expect(slots[0]?.autoCompactSessions).toBe(1)
})

test('weekly tempo comes from the Claude weekly window', async () => {
  const quotas: QuotaRow[] = [{ provider: 'Claude', windows: [{ label: 'weekly', percentUsed: 70, resetsAt: NOW + 3.5 * DAY }], asOf: NOW, missing: null }]
  expect(weeklyTempo(quotas, NOW)).toEqual({ used: 70, tempo: 50 })
})

test('/suggestions text lists snoozed suggestions and counters', async () => {
  const habits = many(3, { peakTokens: BIG_SESSION_TOKENS + 1, commands: { hub: 1 } })
  const text = suggestionsText(input(habits, { used: 90, tempo: 50 }), snoozeFor({}, 'brake', NOW, 'apply'))
  expect(text).toContain('applied, quiet for 14 days')
  expect(text).toContain('/hub×3')
  expect(suggestionsText(input([]), {})).toContain('No suggestions right now.')
})
