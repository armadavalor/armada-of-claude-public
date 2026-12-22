import { expect, test } from 'claude-code/testing'

import {
  CACHE_TTL_MS,
  KEEP_WARM_LEAD_MS,
  MAX_WARM_PINGS,
  MIN_CONTEXT_TOKENS,
  RESUBMIT_GRACE_MS,
  cacheBand,
  isAutomatedPrompt,
  isCacheCold,
  shouldBlockSubmit,
  shouldPing,
  warmLabel,
} from './cacheTaxLib'

const T0 = 1_000_000
const BIG = MIN_CONTEXT_TOKENS + 10_000

test('cacheBand: warm, cold, small context, unknown', () => {
  expect(cacheBand(T0, T0 + CACHE_TTL_MS - 3 * 60_000, BIG)).toEqual({ text: 'cache warm · ~3 min left', tone: 'dim' })
  const cold = cacheBand(T0, T0 + CACHE_TTL_MS + 1, 50_000)
  expect(cold?.tone).toBe('warning')
  expect(cold?.text).toBe('cache COLD · the next message re-reads ~50k tokens')
  expect(cacheBand(T0, T0 + CACHE_TTL_MS + 1, MIN_CONTEXT_TOKENS - 1)).toBeNull()
  expect(cacheBand(0, T0, BIG)).toBeNull()
})

test('isCacheCold boundary', () => {
  expect(isCacheCold(T0, T0 + CACHE_TTL_MS - 1)).toBe(false)
  expect(isCacheCold(T0, T0 + CACHE_TTL_MS)).toBe(true)
  expect(isCacheCold(0, T0)).toBe(false)
})

test('shouldBlockSubmit: blocks the first try, lets a resend, slash commands and small contexts through', () => {
  const now = T0 + CACHE_TTL_MS + 10
  const base = { text: 'keep going', lastTurnAt: T0, now, tokens: BIG, warnedAt: 0 }
  expect(shouldBlockSubmit(base)).toBe(true)
  expect(shouldBlockSubmit({ ...base, warnedAt: now - 1000 })).toBe(false)
  expect(shouldBlockSubmit({ ...base, warnedAt: now - RESUBMIT_GRACE_MS - 1 })).toBe(true)
  expect(shouldBlockSubmit({ ...base, text: '/clear' })).toBe(false)
  expect(shouldBlockSubmit({ ...base, text: 'hive: turn' })).toBe(false)
  expect(shouldBlockSubmit({ ...base, tokens: MIN_CONTEXT_TOKENS - 1 })).toBe(false)
  expect(shouldBlockSubmit({ ...base, lastTurnAt: now - 1000 })).toBe(false)
})

test('keep-warm pings only in the last minutes before the TTL, once, up to the cap', () => {
  const base = { keepWarm: true, lastTurnAt: T0, pings: 0, pingPending: false }
  const inLead = T0 + CACHE_TTL_MS - KEEP_WARM_LEAD_MS + 1
  expect(shouldPing({ ...base, now: inLead })).toBe(true)
  expect(shouldPing({ ...base, now: T0 + 10 * 60_000 })).toBe(false)
  expect(shouldPing({ ...base, now: T0 + CACHE_TTL_MS + 1 })).toBe(false)
  expect(shouldPing({ ...base, now: inLead, keepWarm: false })).toBe(false)
  expect(shouldPing({ ...base, now: inLead, pingPending: true })).toBe(false)
  expect(shouldPing({ ...base, now: inLead, pings: MAX_WARM_PINGS })).toBe(false)
  expect(shouldPing({ ...base, now: inLead, lastTurnAt: 0 })).toBe(false)
})

test('keep-warm skips the ping when 5h is at 80% or the week is in BRAKE', () => {
  const base = { keepWarm: true, lastTurnAt: T0, pings: 0, pingPending: false }
  const now = T0 + CACHE_TTL_MS - KEEP_WARM_LEAD_MS + 1
  const half = new Date(now + 3.5 * 24 * 60 * 60_000).toISOString() // 50% of the week has passed
  const week = (pct: number) => ({ kind: 'seven_day', percentUsed: pct, resetsAt: half })
  expect(shouldPing({ ...base, now, rateLimits: [] })).toBe(true)
  expect(shouldPing({ ...base, now, rateLimits: [{ kind: 'five_hour', percentUsed: 79.9 }, week(60)] })).toBe(true)
  expect(shouldPing({ ...base, now, rateLimits: [{ kind: 'five_hour', percentUsed: 80 }] })).toBe(false)
  expect(shouldPing({ ...base, now, rateLimits: [week(60.1)] })).toBe(false)
  // First hour of the week: the tempo floor is 14%, so 20% use is not BRAKE.
  const fresh = new Date(now + 7 * 24 * 60 * 60_000).toISOString()
  expect(shouldPing({ ...base, now, rateLimits: [{ kind: 'seven_day', percentUsed: 20, resetsAt: fresh }] })).toBe(true)
  expect(shouldPing({ ...base, now, rateLimits: [{ kind: 'seven_day', percentUsed: 25, resetsAt: fresh }] })).toBe(false)
  // Tempo off: no BRAKE, the 5h 80% rule stays.
  expect(shouldPing({ ...base, now, rateLimits: [week(60.1)], tempoOff: true })).toBe(true)
  expect(shouldPing({ ...base, now, rateLimits: [{ kind: 'five_hour', percentUsed: 80 }], tempoOff: true })).toBe(false)
})

test('keep-warm label shows state and ping count', () => {
  expect(warmLabel(false, 0)).toBe('off')
  expect(warmLabel(true, 0)).toBe('on')
  expect(warmLabel(true, 2)).toBe(`on (2/${MAX_WARM_PINGS})`)
})

// 2026-11-06 audit: nobody resends a dropped automated prompt, so the orchestrator or child session hangs for hours.
test('isAutomatedPrompt: automated origins and system wrappers pass, a human message gets the warning', () => {
  for (const kind of ['peer', 'peer-send-message', 'task-notification', 'scheduled-trigger', 'plugin', 'coordinator', 'auto-continuation']) {
    expect(isAutomatedPrompt(kind, 'keep going')).toBe(true)
  }
  expect(isAutomatedPrompt('sdk', '<system-reminder> The session "x" you started finished a turn.')).toBe(true)
  expect(isAutomatedPrompt(undefined, '  <side-sessions-event>')).toBe(true)
  expect(isAutomatedPrompt('composer', 'is it done')).toBe(false)
  expect(isAutomatedPrompt('sdk', 'good morning')).toBe(false)
  expect(isAutomatedPrompt(undefined, 'continue')).toBe(false)
})
