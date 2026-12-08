import { expect, test } from 'claude-code/testing'

const NOW = 1_800_000_000_000
const bandProps = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} }
const SEEDED = { lastTurnAt: NOW - 10 * 60_000, tokens: 80_000, warnedAt: 0, tick: 0, keepWarm: false, pings: 0, pingPending: false }

for (const surface of ['terminal', 'desktop'] as const) {
  test(`band shows the keep-warm toggle on ${surface}`, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    on('ui.render', ($, e) => {
      const { Box } = $.ui.resolve(e)
      return <Box />
    })
    on('state.get', { plugin: 'cache-tax' }, ($, e, next) =>
      e.key === 'cacheTax' ? { value: { value: SEEDED, version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'cache-tax', surface, component: 'AbovePrompt', props: bandProps })
    expect(await ui.find({ text: /cache sıcak/ })).toBeDefined()
    const button = await ui.find({ type: 'Button', key: 'keep-warm' })
    expect(button).toBeDefined()
  })
}

// A fresh session (no turn yet, keep-warm off) still shows the toggle: it is the only way to turn it on.
test('fresh session: the keep-warm toggle shows before the first turn', async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  on('ui.render', ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
  const ui = await $.ui.mount({ plugin: 'cache-tax', surface: 'terminal', component: 'AbovePrompt', props: bandProps })
  expect(await ui.find({ type: 'Button', key: 'keep-warm' })).toBeDefined()
})
