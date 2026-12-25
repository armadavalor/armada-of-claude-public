import { expect, test } from 'claude-code/testing'

import type { QuotaRow } from '../types'
import { layoutOf, quotaShape, resetText, toggleKey } from './cards'
import { ringSource } from './icons'

const NOW = 1_800_000_000_000
const HOUR = 3_600_000
const paneProps = { title: 'Armada of Claude', isFocused: false, bodyColumns: 80, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }
const quota = (provider: string): QuotaRow => ({ provider, windows: [{ label: '5-hour', percentUsed: 20, resetsAt: NOW + 4 * HOUR }], asOf: NOW, missing: null })
const ALL = [quota('Claude'), quota('Codex'), quota('Antigravity')]

test('quotaShape: one card fills the row, two and three share it, a narrow pane stacks them', () => {
  const wide = layoutOf(77, true)
  expect(quotaShape(1, wide)).toEqual({ isStacked: false, isRingAbove: false, isSpread: true })
  expect(quotaShape(2, wide)).toEqual({ isStacked: false, isRingAbove: false, isSpread: false })
  expect(quotaShape(3, wide)).toEqual({ isStacked: false, isRingAbove: true, isSpread: false })
  expect(quotaShape(3, layoutOf(44, true)).isStacked).toBe(true)
  expect(quotaShape(1, layoutOf(44, true))).toEqual({ isStacked: false, isRingAbove: false, isSpread: false })
})

test('four providers sit in two rows of two', async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  on('state.get', { plugin: 'armada' }, ($, e, next) => (e.key === 'quotas' ? { value: { value: [...ALL, quota('Claude CLI')], version: 1 } } : next(e)))
  const ui = await $.ui.mount({ plugin: 'armada', surface: 'desktop', component: 'Pane', props: paneProps, requestId: 'armada' })
  const rows = (await ui.findAll({ type: 'Box' })).filter(b => b.key?.startsWith('quotas:'))
  expect(rows.map(r => r.props.flexDirection)).toEqual(['row', 'row'])
})

for (const count of [1, 2, 3]) {
  test(`${count} provider(s) with numbers: as many cards, each an equal share`, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    const quotas = ALL.map((q, i) => (i < count ? q : { ...q, windows: [], missing: 'none' }))
    on('state.get', { plugin: 'armada' }, ($, e, next) => (e.key === 'quotas' ? { value: { value: quotas, version: 1 } } : next(e)))
    const ui = await $.ui.mount({ plugin: 'armada', surface: 'desktop', component: 'Pane', props: paneProps, requestId: 'armada' })
    const cards = (await ui.findAll({ type: 'Box' })).filter(b => b.key?.startsWith('card:quota:'))
    expect(cards.map(c => c.key)).toEqual(ALL.slice(0, count).map(q => `card:quota:${q.provider}`))
    for (const c of cards) expect([c.props.flexGrow, c.props.width]).toEqual([1, '0%'])
  })
}

test('resetText: the weekly window names its reset day and hour, never a fill estimate', () => {
  const now = new Date(2026, 11, 24, 21, 0).getTime()
  const sat = new Date(2026, 11, 26, 9, 0).getTime() - 100
  expect(resetText({ label: 'weekly', percentUsed: 87, resetsAt: sat }, now)).toBe('Sat 09:00 · 1d 11h left')
  expect(resetText({ label: '5-hour', percentUsed: 90, resetsAt: now + 3 * HOUR }, now)).toBe('3h 0m left')
  expect(resetText({ label: 'weekly', percentUsed: 100, resetsAt: null }, now)).toBe('reset time unknown')
})

test('ringSource draws no arc at 0 and keeps the arc within the ring past 100', () => {
  const arcs = (s: string) => s.match(/<circle/g)?.length
  expect(arcs(ringSource(0, '#fff'))).toBe(1)
  expect(arcs(ringSource(35, '#fff'))).toBe(2)
  expect(ringSource(140, '#fff')).toBe(ringSource(100, '#fff'))
})

test('a desktop toggle changes its key when it opens, the terminal one keeps it', () => {
  const desktop = layoutOf(80, true)
  expect(toggleKey(desktop, 'sec:help', false)).toBe('sec:help')
  expect(toggleKey(desktop, 'sec:help', true)).toBe('sec:help:open')
  expect(toggleKey(layoutOf(80, false), 'sec:help', true)).toBe('sec:help')
})
