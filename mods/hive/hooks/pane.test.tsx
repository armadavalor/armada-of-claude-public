import { expect, test } from 'claude-code/testing'

import type { HiveView } from '../types'

const paneProps = { title: 'Armada · Hive', isFocused: false, bodyColumns: 80, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }
const AT = new Date(2026, 9, 21, 3, 15).getTime()
const VIEW: HiveView = {
  status: 'WORK',
  reason: 'quota is on tempo',
  band: 'Hive WORK · 5h 42% · week 31% (tempo 35%) · #29 · workers 1',
  events: [{ at: AT, text: 'prompt: hive: turn' }],
  upcoming: ['morning · daily 08:30'],
  watchdog: [{ name: 'panel', isOk: false, at: AT, summary: 'connection refused' }],
  hasConfig: true,
}
const bandProps = { hasSurvey: false, isWorking: false, isCollapsed: false, maxRows: 3, bodyColumns: 80, scroll: { offset: 0, bodyRows: 3 }, view: {} }

for (const surface of ['terminal', 'desktop'] as const) {
  test(`band text (${surface})`, async ($, on) => {
    on('state.get', { plugin: 'hive' }, ($, e, next) => (e.key === 'view' ? { value: { value: VIEW, version: 1 } } : next(e)))
    const ui = await $.ui.mount({ plugin: 'hive', surface, component: 'AbovePrompt', props: bandProps })
    expect(await ui.find({ text: /Hive WORK · 5h 42% · week 31% \(tempo 35%\) · #29 · workers 1/ })).toBeDefined()
  })

  test(`panel headings and rows (${surface})`, async ($, on) => {
    on('state.get', { plugin: 'hive' }, ($, e, next) => (e.key === 'view' ? { value: { value: VIEW, version: 1 } } : next(e)))
    const ui = await $.ui.mount({ plugin: 'hive', surface, component: 'Pane', props: paneProps, requestId: 'hive' })
    expect(await ui.find({ text: /Recent events/ })).toBeDefined()
    expect(await ui.find({ text: /03:15 prompt: hive: turn/ })).toBeDefined()
    expect(await ui.find({ text: /morning · daily 08:30/ })).toBeDefined()
    expect(await ui.find({ text: /failed panel/ })).toBeDefined()
  })

  test(`empty panel (${surface})`, async $ => {
    const ui = await $.ui.mount({ plugin: 'hive', surface, component: 'Pane', props: paneProps, requestId: 'hive' })
    expect(await ui.find({ text: /No events yet/ })).toBeDefined()
    expect(await ui.find({ text: /no hive.json/ })).toBeDefined()
  })
}
