import { expect, test } from 'claude-code/testing'

import type { CouncilState } from '../types'
import { EMPTY } from './councilLib'

const paneProps = { title: 'Konsey', isFocused: false, bodyColumns: 80, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }
const LIVE: CouncilState = {
  ...EMPTY,
  id: 'r1',
  topic: 'Monorepo mu?',
  stage: 'review',
  speaker: 'opus',
  seats: [
    { id: 'fable', name: 'Fable', provider: 'anthropic', model: 'fable', isChair: true, status: 'done', note: null },
    { id: 'opus', name: 'Opus', provider: 'anthropic', model: 'opus', isChair: false, status: 'thinking', note: null },
    { id: 'yerel', name: 'Yerel', provider: 'local', model: '—', isChair: false, status: 'absent', note: 'yerel model yok' },
  ],
  lines: [{ member: 'opus', stage: 'opinions', text: 'Monorepo, tek CI.' }],
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`boş masa (${surface})`, async $ => {
    const ui = await $.ui.mount({ plugin: 'llm-council', surface, component: 'Pane', props: paneProps, requestId: 'llm-council' })
    expect(await ui.find({ text: /LLM konseyi/ })).toBeDefined()
  })

  test(`canlı toplantı çizilir (${surface})`, async ($, on) => {
    on('state.get', { plugin: 'llm-council' }, ($, e, next) => (e.key === 'council' ? { value: { value: LIVE, version: 1 } } : next(e)))
    const ui = await $.ui.mount({ plugin: 'llm-council', surface, component: 'Pane', props: paneProps, requestId: 'llm-council' })
    expect(await ui.find({ text: /Konu: Monorepo mu\?/ })).toBeDefined()
    expect(await ui.find({ text: /Anonim çapraz/ })).toBeDefined()
    expect(await ui.find({ text: /Opus · 1 · Bağımsız/ })).toBeDefined()
    if (surface === 'desktop') expect(await ui.find({ type: 'Svg' })).toBeDefined()
    else expect(await ui.find({ text: /▶ Opus \[thinking\]/ })).toBeDefined()
  })
}

test('/council boşken masayı açar', async ($, on) => {
  const opened: string[] = []
  on('ui.open', ($, e) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  const { text } = await $.command.run({ command: 'council', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  expect(opened).toEqual(['llm-council'])
  expect(text).toMatch(/açıldı/)
})

test('canlı toplantıda Durdur düğmesi; çalışan yoksa /council dur bunu söyler', async ($, on) => {
  on('state.get', { plugin: 'llm-council' }, ($, e, next) => (e.key === 'council' ? { value: { value: LIVE, version: 1 } } : next(e)))
  const ui = await $.ui.mount({ plugin: 'llm-council', surface: 'terminal', component: 'Pane', props: paneProps, requestId: 'llm-council' })
  expect(await ui.find({ key: 'council-stop' })).toBeDefined()
  const { text } = await $.command.run({ command: 'council', args: 'dur', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  expect(text).toMatch(/Çalışan konsey yok/)
})
