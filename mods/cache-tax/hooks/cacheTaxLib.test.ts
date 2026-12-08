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

test('cacheBand: sıcak, soğuk, küçük bağlam, bilinmeyen', () => {
  expect(cacheBand(T0, T0 + CACHE_TTL_MS - 3 * 60_000, BIG)).toEqual({ text: 'cache sıcak · ~3dk kaldı', tone: 'dim' })
  const cold = cacheBand(T0, T0 + CACHE_TTL_MS + 1, 50_000)
  expect(cold?.tone).toBe('warning')
  expect(cold?.text).toBe('cache SOĞUK · sonraki mesaj ~50 bin token yeniden okur')
  expect(cacheBand(T0, T0 + CACHE_TTL_MS + 1, MIN_CONTEXT_TOKENS - 1)).toBeNull()
  expect(cacheBand(0, T0, BIG)).toBeNull()
})

test('isCacheCold sınırı', () => {
  expect(isCacheCold(T0, T0 + CACHE_TTL_MS - 1)).toBe(false)
  expect(isCacheCold(T0, T0 + CACHE_TTL_MS)).toBe(true)
  expect(isCacheCold(0, T0)).toBe(false)
})

test('shouldBlockSubmit: ilk engel, tekrar geçer, slash ve küçük bağlam geçer', () => {
  const now = T0 + CACHE_TTL_MS + 10
  const base = { text: 'devam et', lastTurnAt: T0, now, tokens: BIG, warnedAt: 0 }
  expect(shouldBlockSubmit(base)).toBe(true)
  expect(shouldBlockSubmit({ ...base, warnedAt: now - 1000 })).toBe(false)
  expect(shouldBlockSubmit({ ...base, warnedAt: now - RESUBMIT_GRACE_MS - 1 })).toBe(true)
  expect(shouldBlockSubmit({ ...base, text: '/clear' })).toBe(false)
  expect(shouldBlockSubmit({ ...base, text: 'kovan: tur' })).toBe(false)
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

test('keep-warm skips the ping when 5h is at 80% or the week is in FREN', () => {
  const base = { keepWarm: true, lastTurnAt: T0, pings: 0, pingPending: false }
  const now = T0 + CACHE_TTL_MS - KEEP_WARM_LEAD_MS + 1
  const half = new Date(now + 3.5 * 24 * 60 * 60_000).toISOString() // haftanın %50'si geçti
  const week = (pct: number) => ({ kind: 'seven_day', percentUsed: pct, resetsAt: half })
  expect(shouldPing({ ...base, now, rateLimits: [] })).toBe(true)
  expect(shouldPing({ ...base, now, rateLimits: [{ kind: 'five_hour', percentUsed: 79.9 }, week(60)] })).toBe(true)
  expect(shouldPing({ ...base, now, rateLimits: [{ kind: 'five_hour', percentUsed: 80 }] })).toBe(false)
  expect(shouldPing({ ...base, now, rateLimits: [week(60.1)] })).toBe(false)
  // Haftanın ilk saati: tempo tabanı %14, %20 kullanım FREN değil.
  const fresh = new Date(now + 7 * 24 * 60 * 60_000).toISOString()
  expect(shouldPing({ ...base, now, rateLimits: [{ kind: 'seven_day', percentUsed: 20, resetsAt: fresh }] })).toBe(true)
  expect(shouldPing({ ...base, now, rateLimits: [{ kind: 'seven_day', percentUsed: 25, resetsAt: fresh }] })).toBe(false)
  // Tempo düğmesi kapalı: FREN yok, 5h %80 kuralı kalır.
  expect(shouldPing({ ...base, now, rateLimits: [week(60.1)], tempoOff: true })).toBe(true)
  expect(shouldPing({ ...base, now, rateLimits: [{ kind: 'five_hour', percentUsed: 80 }], tempoOff: true })).toBe(false)
})

test('keep-warm label shows state and ping count', () => {
  expect(warmLabel(false, 0)).toBe('kapalı')
  expect(warmLabel(true, 0)).toBe('açık')
  expect(warmLabel(true, 2)).toBe(`açık (2/${MAX_WARM_PINGS})`)
})

// 2026-11-06 denetimi: düşürülen otomatik istemi kimse yeniden göndermiyor, orkestratör/çocuk saatlerce takılıyor.
test('isAutomatedPrompt: otomatik kaynak ve sistem sarmalı geçer, insan mesajı uyarılır', () => {
  for (const kind of ['peer', 'peer-send-message', 'task-notification', 'scheduled-trigger', 'plugin', 'coordinator', 'auto-continuation']) {
    expect(isAutomatedPrompt(kind, 'devam et')).toBe(true)
  }
  expect(isAutomatedPrompt('sdk', '<system-reminder> The session "x" you started finished a turn.')).toBe(true)
  expect(isAutomatedPrompt(undefined, '  <side-sessions-event>')).toBe(true)
  expect(isAutomatedPrompt('composer', 'bitti mi')).toBe(false)
  expect(isAutomatedPrompt('sdk', 'günaydın')).toBe(false)
  expect(isAutomatedPrompt(undefined, 'devam')).toBe(false)
})
