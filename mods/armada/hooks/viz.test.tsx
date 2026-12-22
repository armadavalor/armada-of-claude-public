import { expect, test } from 'claude-code/testing'

import type { QuotaRow, QuotaWindow } from '../types'
import { alertState, alertToasts, barParts, burnEta, burnLabel, claudeTempo, markerPx, otherQuotas, sparkBlocks, tempoTone, windowMs, windowTone } from './viz'

const NOW = 1_800_000_000_000
const HOUR = 3_600_000
const DAY = 24 * HOUR

const win = (label: string, percentUsed: number, resetsAt: number | null): QuotaWindow => ({ label, percentUsed, resetsAt })

test('markerPx stays inside the bar and follows the tempo', async () => {
  expect(markerPx(50, 200)).toBe(100)
  expect(markerPx(0, 200)).toBe(1)
  expect(markerPx(100, 200)).toBe(199)
  expect(markerPx(250, 200)).toBe(199)
})

test('barParts: filled line, rest, one marker cell at the tempo', async () => {
  const text = (...a: Parameters<typeof barParts>) => barParts(...a).map(p => p.text).join('')
  expect(text(50, 10, null)).toBe('━━━━━─────')
  expect(text(50, 10, 30)).toBe('━━━┃━─────')
  expect(text(30, 10, 70)).toBe('━━━────┃──')
  expect(text(0, 10, 100)).toBe('─────────┃')
  expect(barParts(50, 10, 30).map(p => p.kind)).toEqual(['fill', 'marker', 'fill', 'rest'])
})

test('tempoTone: green on pace, amber over, red past the BRAKE margin', async () => {
  expect(tempoTone({ used: 30, tempo: 30 })).toBe('success')
  expect(tempoTone({ used: 35, tempo: 30 })).toBe('warning')
  expect(tempoTone({ used: 41, tempo: 30 })).toBe('error')
})

test('windowTone is pace-based on weekly windows, usage-based on others', async () => {
  const half = NOW + 3.5 * DAY
  expect(windowTone(win('weekly', 58, half), NOW)).toBe('warning')
  expect(windowTone(win('weekly', 70, half), NOW)).toBe('error')
  expect(windowTone(win('weekly', 40, half), NOW)).toBe('success')
  expect(windowTone(win('5-hour', 72, NOW + HOUR), NOW)).toBe('warning')
  expect(windowTone(win('weekly', 90, null), NOW)).toBe('error')
})

test('windowMs reads the window length from its label', async () => {
  expect(windowMs('5-hour')).toBe(5 * HOUR)
  expect(windowMs('weekly')).toBe(7 * DAY)
  expect(windowMs('monthly')).toBeNull()
})

test('burnEta: when the window fills at the pace so far', async () => {
  // 50% used after 2.5 of 5 hours: fills exactly at the reset, so not before it.
  expect(burnEta(win('5-hour', 50, NOW + 2.5 * HOUR), NOW)).toBeNull()
  // 60% after 2 of 5 hours: 40% left at 30%/hour = 80 min, reset is in 3 hours.
  expect(burnEta(win('5-hour', 60, NOW + 3 * HOUR), NOW)).toBe(80 * 60_000)
  // Already full.
  expect(burnEta(win('5-hour', 100, NOW + HOUR), NOW)).toBe(0)
  // Too little history, nothing used, unknown window, unknown reset.
  expect(burnEta(win('5-hour', 5, NOW + 5 * HOUR - 60_000), NOW)).toBeNull()
  expect(burnEta(win('5-hour', 0, NOW + 3 * HOUR), NOW)).toBeNull()
  expect(burnEta(win('monthly', 60, NOW + 3 * HOUR), NOW)).toBeNull()
  expect(burnEta(win('5-hour', 60, null), NOW)).toBeNull()
})

test('burnLabel is empty unless the window will fill before its reset', async () => {
  expect(burnLabel(win('5-hour', 60, NOW + 3 * HOUR), NOW)).toBe('full in ~1h 20m')
  expect(burnLabel(win('5-hour', 100, NOW + HOUR), NOW)).toBe('full')
  expect(burnLabel(win('5-hour', 20, NOW + 2.5 * HOUR), NOW)).toBe('')
})

const claude = (windows: QuotaWindow[]): QuotaRow[] => [{ provider: 'Claude', windows, asOf: NOW, missing: null }]

test('claudeTempo: state of the weekly window, null when unknown, off when the switch is', async () => {
  const quotas = claude([win('5-hour', 72, NOW + HOUR), win('weekly', 58, NOW + 3.5 * DAY)])
  expect(claudeTempo(quotas, NOW)).toEqual({ used: 58, tempo: 50, off: false })
  expect(claudeTempo(quotas, NOW, true)?.off).toBe(true)
  expect(claudeTempo([], NOW)).toBeNull()
  expect(windowTone(win('weekly', 70, NOW + 3.5 * DAY), NOW, true)).toBe('warning')
})

test('sparkBlocks scales to the tallest day; a quiet day stays the lowest block', async () => {
  expect(sparkBlocks([0, 50, 100])).toBe('▁▅█')
  expect(sparkBlocks([1, 100])).toBe('▂█')
  expect(sparkBlocks([0, 0, 0])).toBe('▁▁▁')
  expect(sparkBlocks([])).toBe('')
  expect(sparkBlocks([3, 6, 9, 12])).toHaveLength(4)
})

test('alertToasts fires once per crossing and again after dropping below', () => {
  const off = { brake: false, five: false }
  expect(alertToasts(off, { brake: true, five: false })).toHaveLength(1)
  expect(alertToasts({ brake: true, five: false }, { brake: true, five: false })).toEqual([])
  expect(alertToasts({ brake: true, five: true }, off)).toEqual([])
  expect(alertToasts(off, { brake: true, five: true })).toHaveLength(2)
})

test('alertState: 5h at 80% and weekly BRAKE', () => {
  const q = (five: number, week: number, resetsAt: number) => [{ provider: 'Claude', asOf: NOW, missing: null, windows: [
    { label: '5-hour', percentUsed: five, resetsAt: NOW + 1000 },
    { label: 'weekly', percentUsed: week, resetsAt },
  ] }] as never
  const halfWeek = NOW + 3.5 * 24 * 3_600_000
  expect(alertState(q(79, 50, halfWeek), NOW)).toEqual({ brake: false, five: false })
  expect(alertState(q(80, 70, halfWeek), NOW)).toEqual({ brake: true, five: true })
})

test('otherQuotas: every provider but Claude by its fullest window, missing ones skipped', async () => {
  const quotas: QuotaRow[] = [
    { provider: 'Claude', windows: [win('5-hour', 78, NOW + HOUR)], asOf: NOW, missing: null },
    { provider: 'Codex', windows: [win('5-hour', 61, NOW + HOUR), win('weekly', 10, NOW + DAY)], asOf: NOW, missing: null },
    { provider: 'Antigravity', windows: [], asOf: null, missing: 'none' },
  ]
  expect(otherQuotas(quotas, NOW)).toEqual([{ text: 'Codex 61%', tone: 'warning' }])
  expect(otherQuotas([], NOW)).toEqual([])
})
