import { expect, test } from 'claude-code/testing'

import type { QuotaRow, QuotaWindow } from '../types'
import { alertState, alertToasts, badgeItems, barWithMarker, burnEta, burnLabel, compactParts, markerPx, sparkBlocks, tempoPct, tempoTone, windowMs, windowTone } from './viz'

const NOW = 1_800_000_000_000
const HOUR = 3_600_000
const DAY = 24 * HOUR

const win = (label: string, percentUsed: number, resetsAt: number | null): QuotaWindow => ({ label, percentUsed, resetsAt })

test('tempoPct is the elapsed share of the week, clamped', async () => {
  expect(tempoPct(NOW + 7 * DAY, NOW)).toBe(0)
  expect(tempoPct(NOW + 3.5 * DAY, NOW)).toBe(50)
  expect(tempoPct(NOW, NOW)).toBe(100)
  expect(tempoPct(NOW - DAY, NOW)).toBe(100)
  expect(tempoPct(NOW + 30 * DAY, NOW)).toBe(0)
})

test('markerPx stays inside the bar and follows the tempo', async () => {
  expect(markerPx(50, 200)).toBe(100)
  expect(markerPx(0, 200)).toBe(1)
  expect(markerPx(100, 200)).toBe(199)
  expect(markerPx(250, 200)).toBe(199)
})

test('barWithMarker puts one marker cell at the tempo, none without a tempo', async () => {
  expect(barWithMarker(50, 10, null)).toBe('█████░░░░░')
  expect(barWithMarker(50, 10, 30)).toBe('███│█░░░░░')
  expect(barWithMarker(0, 10, 100)).toBe('░░░░░░░░░│')
  expect(barWithMarker(50, 10, 30)).toHaveLength(10)
})

test('tempoTone: green on pace, amber over, red past the FREN margin', async () => {
  expect(tempoTone({ used: 30, tempo: 30 })).toBe('success')
  expect(tempoTone({ used: 35, tempo: 30 })).toBe('warning')
  expect(tempoTone({ used: 41, tempo: 30 })).toBe('error')
})

test('windowTone is pace-based on weekly windows, usage-based on others', async () => {
  const half = NOW + 3.5 * DAY
  expect(windowTone(win('haftalık', 58, half), NOW)).toBe('warning')
  expect(windowTone(win('haftalık', 70, half), NOW)).toBe('error')
  expect(windowTone(win('haftalık', 40, half), NOW)).toBe('success')
  expect(windowTone(win('5 saat', 72, NOW + HOUR), NOW)).toBe('warning')
  expect(windowTone(win('haftalık', 90, null), NOW)).toBe('error')
})

test('windowMs reads the window length from its label', async () => {
  expect(windowMs('5 saat')).toBe(5 * HOUR)
  expect(windowMs('haftalık')).toBe(7 * DAY)
  expect(windowMs('aylık')).toBeNull()
})

test('burnEta: when the window fills at the pace so far', async () => {
  // 50% used after 2.5 of 5 hours: fills exactly at the reset, so not before it.
  expect(burnEta(win('5 saat', 50, NOW + 2.5 * HOUR), NOW)).toBeNull()
  // 60% after 2 of 5 hours: 40% left at 30%/hour = 80 min, reset is in 3 hours.
  expect(burnEta(win('5 saat', 60, NOW + 3 * HOUR), NOW)).toBe(80 * 60_000)
  // Already full.
  expect(burnEta(win('5 saat', 100, NOW + HOUR), NOW)).toBe(0)
  // Too little history, nothing used, unknown window, unknown reset.
  expect(burnEta(win('5 saat', 5, NOW + 5 * HOUR - 60_000), NOW)).toBeNull()
  expect(burnEta(win('5 saat', 0, NOW + 3 * HOUR), NOW)).toBeNull()
  expect(burnEta(win('aylık', 60, NOW + 3 * HOUR), NOW)).toBeNull()
  expect(burnEta(win('5 saat', 60, null), NOW)).toBeNull()
})

test('burnLabel is empty unless the window will fill before its reset', async () => {
  expect(burnLabel(win('5 saat', 60, NOW + 3 * HOUR), NOW)).toMatch(/^⚡ ~.*1 sa 20 dk.* dolar$/)
  expect(burnLabel(win('5 saat', 100, NOW + HOUR), NOW)).toBe('doldu')
  expect(burnLabel(win('5 saat', 20, NOW + 2.5 * HOUR), NOW)).toBe('')
})

const claude = (windows: QuotaWindow[]): QuotaRow[] => [{ provider: 'Claude', windows, asOf: NOW, missing: null }]

test('badgeItems: 5h, 7d, tempo state, model', async () => {
  const quotas = claude([win('5 saat', 72, NOW + HOUR), win('haftalık', 58, NOW + 3.5 * DAY)])
  const b = badgeItems(quotas, NOW, 'claude-opus-5-5')
  expect(b.map(x => x.key)).toEqual(['5h', '7d', 'tempo', 'model'])
  expect(b[0]).toMatchObject({ value: '%72', tone: 'warning' })
  expect(b[1]).toMatchObject({ value: '%58', tone: 'warning' })
  expect(b[2]).toMatchObject({ value: 'DİKKAT', tone: 'warning' })
  expect(b[3]).toMatchObject({ value: 'opus-5-5', tone: 'claude' })
})

test('badgeItems shows a dim dash for missing data, never a guess', async () => {
  const b = badgeItems([], NOW, '')
  expect(b.map(x => x.value)).toEqual(['—', '—', '—', '—'])
  expect(b.every(x => x.tone === null)).toBe(true)
})

test('sparkBlocks scales to the tallest day; a quiet day stays the lowest block', async () => {
  expect(sparkBlocks([0, 50, 100])).toBe('▁▅█')
  expect(sparkBlocks([1, 100])).toBe('▂█')
  expect(sparkBlocks([0, 0, 0])).toBe('▁▁▁')
  expect(sparkBlocks([])).toBe('')
  expect(sparkBlocks([3, 6, 9, 12])).toHaveLength(4)
})

test('alertToasts fires once per crossing and again after dropping below', () => {
  const off = { fren: false, five: false }
  expect(alertToasts(off, { fren: true, five: false })).toHaveLength(1)
  expect(alertToasts({ fren: true, five: false }, { fren: true, five: false })).toEqual([])
  expect(alertToasts({ fren: true, five: true }, off)).toEqual([])
  expect(alertToasts(off, { fren: true, five: true })).toHaveLength(2)
})

test('alertState: 5h at 80% and weekly FREN', () => {
  const q = (five: number, week: number, resetsAt: number) => [{ provider: 'Claude', asOf: NOW, missing: null, windows: [
    { label: '5 saat', percentUsed: five, resetsAt: NOW + 1000 },
    { label: 'haftalık', percentUsed: week, resetsAt },
  ] }] as never
  const halfWeek = NOW + 3.5 * 24 * 3_600_000
  expect(alertState(q(79, 50, halfWeek), NOW)).toEqual({ fren: false, five: false })
  expect(alertState(q(80, 70, halfWeek), NOW)).toEqual({ fren: true, five: true })
})

test('compactParts: one line, Claude 5h + 7d/tempo, other providers by their worst window, missing ones skipped', async () => {
  const quotas: QuotaRow[] = [
    { provider: 'Claude', windows: [win('5 saat', 78, NOW + HOUR), win('haftalık', 48, NOW + 3.5 * DAY)], asOf: NOW, missing: null },
    { provider: 'Codex', windows: [win('5 saat', 31, NOW + HOUR), win('haftalık', 10, NOW + DAY)], asOf: NOW, missing: null },
    { provider: 'Antigravity', windows: [], asOf: null, missing: 'yok' },
  ]
  const parts = compactParts(quotas, NOW)
  expect(parts.map(p => p.text).join('')).toBe('C 5h 78% · 7d 48%/50 │ Cx 31%')
  expect(parts.find(p => p.text === '78%')?.tone).toBe('warning')
  expect(parts.find(p => p.text === '48%/50')?.tone).toBe('success')
})

test('compactParts: empty without usable rows', async () => {
  expect(compactParts([], NOW)).toEqual([])
  expect(compactParts([{ provider: 'Claude', windows: [], asOf: null, missing: 'x' }], NOW)).toEqual([])
})
