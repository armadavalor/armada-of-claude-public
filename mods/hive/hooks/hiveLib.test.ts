import { expect, test } from 'claude-code/testing'

import { bandText, contextEntry, deploymentTasks, dueRoutines, governor, tempoPct, turnIntervalMs, WATCHDOG_EMPTY, watchdogStep, workerDenial } from './hiveLib'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const NOW = new Date(2026, 9, 21, 12, 0).getTime()
// 35% of the week has passed: 65% of the 7 days is left until the reset.
const RESET_AT_35 = NOW + 0.65 * 7 * DAY

test('tempo: elapsed percentage of the weekly window', () => {
  expect(Math.round(tempoPct(NOW, RESET_AT_35))).toBe(35)
  expect(tempoPct(NOW, NOW)).toBe(100)
  expect(tempoPct(NOW, NOW + 7 * DAY)).toBe(100 / 7)
  // Floor on the first day of the week: 10% use is not BRAKE.
  expect(tempoPct(NOW, NOW + 6.5 * DAY)).toBe(100 / 7)
  expect(governor({ now: NOW, fiveHour: { pct: 10 }, week: { pct: 20, resetsAt: NOW + 7 * DAY } }).status).toBe('WORK')
})

test('governor WAIT: 5-hour limit at 80, weekly at 98', () => {
  const week = { pct: 10, resetsAt: RESET_AT_35 }
  expect(governor({ now: NOW, fiveHour: { pct: 79.9 }, week }).status).toBe('WORK')
  const b = governor({ now: NOW, fiveHour: { pct: 80, resetsAt: NOW + HOUR }, week })
  expect(b.status).toBe('WAIT')
  expect(b.waitUntil).toBe(NOW + HOUR)
  expect(governor({ now: NOW, fiveHour: { pct: 10 }, week: { pct: 98, resetsAt: RESET_AT_35 } }).status).toBe('WAIT')
  expect(governor({ now: NOW, fiveHour: { pct: 10 }, week: { pct: 97.9, resetsAt: RESET_AT_35 } }).status).toBe('SLOW')
})

test('governor USER: 20 min window after the last user prompt, WAIT comes first', () => {
  const ok = { now: NOW, fiveHour: { pct: 10 }, week: { pct: 10, resetsAt: RESET_AT_35 } }
  expect(governor({ ...ok, lastUserPromptAt: NOW - 19 * MIN }).status).toBe('USER')
  expect(governor({ ...ok, lastUserPromptAt: NOW - 20 * MIN }).status).toBe('WORK')
  expect(governor({ ...ok, fiveHour: { pct: 95 }, lastUserPromptAt: NOW - MIN }).status).toBe('WAIT')
})

test('governor SLOW: weekly tempo + 10 limit', () => {
  const g = (pct: number) => governor({ now: NOW, fiveHour: { pct: 10 }, week: { pct, resetsAt: RESET_AT_35 } })
  expect(g(45).status).toBe('WORK')
  expect(g(45.1).status).toBe('SLOW')
  expect(g(45).brake).toBe(undefined)
  expect(g(45.1).brake).toBe(true)
  expect(Math.round(g(45).tempo!)).toBe(35)
})

test('governor: no BRAKE while tempo is off', () => {
  const g = (tempoOff?: boolean) => governor({ now: NOW, fiveHour: { pct: 10 }, week: { pct: 90, resetsAt: RESET_AT_35 }, tempoOff })
  expect(g().brake).toBe(true)
  expect(g(true).brake).toBe(undefined)
  expect(g(true).status).toBe('WORK')
})

test('governor: SLOW without a quota reading', () => {
  expect(governor({ now: NOW }).status).toBe('SLOW')
  expect(governor({ now: NOW, fiveHour: { pct: 10 } }).status).toBe('SLOW')
})

test('turn interval', () => {
  expect(turnIntervalMs('WORK')).toBe(2 * MIN)
  expect(turnIntervalMs('SLOW')).toBe(60 * MIN)
  expect(turnIntervalMs('USER')).toBe(Infinity)
  expect(turnIntervalMs('WAIT')).toBe(Infinity)
})

test('worker gate', () => {
  expect(workerDenial('WORK', 10, 0, 'sonnet')).toBe(null)
  expect(workerDenial('WORK', 10, 0, undefined)).toBe(null)
  expect(workerDenial('WORK', 10, 0, 'opus')).toContain('opus')
  expect(workerDenial('WORK', 10, 0, 'claude-opus-5-5')).toContain('opus')
  expect(workerDenial('WORK', 10, 1, 'sonnet')).toContain('workers already running')
  expect(workerDenial('WORK', 10, 2, 'sonnet', 3)).toBe(null)
  expect(workerDenial('WORK', 10, 3, 'sonnet', 3)).toContain('at most 3')
  expect(workerDenial('WAIT', 10, 0, 'sonnet')).toContain('WAIT')
  expect(workerDenial('SLOW', 70, 0, 'sonnet')).toContain('70%')
  expect(workerDenial('SLOW', 69.9, 0, 'sonnet')).toBe(null)
  expect(workerDenial('SLOW', 10, 0, 'sonnet', 1, true)).toContain('BRAKE')
})

test('schedule: one-off routine', () => {
  const r = [{ name: 'measure', at: '2026-10-21T10:00', prompt: 'hive: routine measure' }]
  expect(dueRoutines(r, new Date(2026, 9, 21, 9, 59).getTime(), new Set())).toEqual([])
  const v = dueRoutines(r, NOW, new Set())
  expect(v.map(x => x.key)).toEqual(['routine:measure:2026-10-21'])
  expect(dueRoutines(r, NOW + 3 * DAY, new Set(['routine:measure:2026-10-21']))).toEqual([])
})

test('schedule: daily routine and the change of day', () => {
  const r = [{ name: 'morning', daily: '08:30', prompt: 'hive: routine morning' }]
  expect(dueRoutines(r, new Date(2026, 9, 21, 8, 29).getTime(), new Set())).toEqual([])
  const done = new Set(['routine:morning:2026-10-21'])
  expect(dueRoutines(r, new Date(2026, 9, 21, 8, 30).getTime(), new Set()).map(x => x.key)).toEqual(['routine:morning:2026-10-21'])
  expect(dueRoutines(r, new Date(2026, 9, 21, 23, 59).getTime(), done)).toEqual([])
  expect(dueRoutines(r, new Date(2026, 9, 22, 0, 30).getTime(), done)).toEqual([])
  expect(dueRoutines(r, new Date(2026, 9, 22, 8, 31).getTime(), done).map(x => x.key)).toEqual(['routine:morning:2026-10-22'])
})

test('watchdog: alert on the second failure, 60 min quiet, recovered once', () => {
  let s = WATCHDOG_EMPTY
  let r = watchdogStep(s, false, NOW)
  expect(r.event).toBe(null)
  r = watchdogStep(r.state, false, NOW + 5 * MIN)
  expect(r.event).toBe('failure')
  r = watchdogStep(r.state, false, NOW + 10 * MIN)
  expect(r.event).toBe(null)
  r = watchdogStep(r.state, false, NOW + 66 * MIN)
  expect(r.event).toBe('failure')
  r = watchdogStep(r.state, true, NOW + 70 * MIN)
  expect(r.event).toBe('recovered')
  r = watchdogStep(r.state, true, NOW + 75 * MIN)
  expect(r.event).toBe(null)
  s = r.state
  expect(s.failures).toBe(0)
  // One failure, then ok: no notification at all.
  r = watchdogStep(watchdogStep(WATCHDOG_EMPTY, false, NOW).state, true, NOW + MIN)
  expect(r.event).toBe(null)
})

test('deployment: tasks that match the changed files', () => {
  const d = [
    { paths: ['src/supervisor/panel/**', 'web/src/**'], tasks: ['project-supervisor-panel'] },
    { paths: ['src/supervisor/vision/**'], tasks: ['project-supervisor-vision'] },
    { paths: ['scripts/line-watchdog.ps1'], tasks: ['project-supervisor-line-watchdog'] },
  ]
  expect(deploymentTasks(d, ['web/src/App.tsx', 'docs/HANDOFF.md'])).toEqual(['project-supervisor-panel'])
  expect(deploymentTasks(d, ['scripts/line-watchdog.ps1', 'src/supervisor/panel/x.py'])).toEqual(['project-supervisor-panel', 'project-supervisor-line-watchdog'])
  expect(deploymentTasks(d, ['README.md'])).toEqual([])
  expect(deploymentTasks(d, ['src\\supervisor\\vision\\a.py'])).toEqual(['project-supervisor-vision'])
})

test('band text', () => {
  const g = governor({ now: NOW, fiveHour: { pct: 42 }, week: { pct: 31, resetsAt: RESET_AT_35 } })
  expect(bandText(g, 42, 31, '#29', 1, 'normal')).toBe('Hive WORK · 5h 42% · week 31% (tempo 35%) · #29 · workers 1')
  expect(bandText(governor({ now: NOW }), undefined, undefined, undefined, 0, 'dry')).toBe('Hive SLOW (dry) · 5h ? · week ? · workers 0')
})

test('context entry: percentage and change since the last turn', () => {
  expect(contextEntry(undefined, 12.4)).toBe('context 12%')
  expect(contextEntry(12, 19.6)).toBe('context 20% (+8)')
  expect(contextEntry(40, 8)).toBe('context 8% (-32)')
})
