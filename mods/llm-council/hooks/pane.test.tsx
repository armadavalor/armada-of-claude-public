import { expect, test } from 'claude-code/testing'

import type { CouncilState } from '../types'
import { EMPTY } from './councilLib'

const paneProps = { title: 'Council', isFocused: false, bodyColumns: 80, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }
const LIVE: CouncilState = {
  ...EMPTY,
  id: 'r1',
  topic: 'Monorepo or not?',
  stage: 'review',
  speaker: 'opus',
  seats: [
    { id: 'fable', name: 'Fable', provider: 'anthropic', model: 'fable', isChair: true, status: 'done', note: null },
    { id: 'opus', name: 'Opus', provider: 'anthropic', model: 'opus', isChair: false, status: 'thinking', note: null },
    { id: 'local', name: 'Local', provider: 'local', model: '—', isChair: false, status: 'absent', note: 'no local model' },
  ],
  lines: [{ member: 'opus', stage: 'opinions', text: 'Monorepo, one CI.' }],
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`empty table (${surface})`, async $ => {
    const ui = await $.ui.mount({ plugin: 'llm-council', surface, component: 'Pane', props: paneProps, requestId: 'llm-council' })
    expect(await ui.find({ text: /LLM council/ })).toBeDefined()
  })

  test(`draws a live meeting (${surface})`, async ($, on) => {
    on('state.get', { plugin: 'llm-council' }, ($, e, next) => (e.key === 'council' ? { value: { value: LIVE, version: 1 } } : next(e)))
    const ui = await $.ui.mount({ plugin: 'llm-council', surface, component: 'Pane', props: paneProps, requestId: 'llm-council' })
    expect(await ui.find({ text: /Topic: Monorepo or not\?/ })).toBeDefined()
    expect(await ui.find({ text: /Anonymous cross/ })).toBeDefined()
    expect(await ui.find({ text: /Opus · 1 · Independent/ })).toBeDefined()
    if (surface === 'desktop') expect(await ui.find({ type: 'Svg' })).toBeDefined()
    else expect(await ui.find({ text: /▶ Opus \[thinking\]/ })).toBeDefined()
  })
}

test('/council with no topic opens the table', async ($, on) => {
  const opened: string[] = []
  on('ui.open', ($, e) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  const { text } = await $.command.run({ command: 'council', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  expect(opened).toEqual(['llm-council'])
  expect(text).toMatch(/opened/)
})

test('a live meeting shows the Stop button; /council stop says so when none is running', async ($, on) => {
  on('state.get', { plugin: 'llm-council' }, ($, e, next) => (e.key === 'council' ? { value: { value: LIVE, version: 1 } } : next(e)))
  const ui = await $.ui.mount({ plugin: 'llm-council', surface: 'terminal', component: 'Pane', props: paneProps, requestId: 'llm-council' })
  expect(await ui.find({ key: 'council-stop' })).toBeDefined()
  const { text } = await $.command.run({ command: 'council', args: 'stop', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  expect(text).toMatch(/No council is running/)
})
