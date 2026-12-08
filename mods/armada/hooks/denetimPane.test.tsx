import { expect, test } from 'claude-code/testing'

import type { DenetimReport } from '../types'
import { monthSpan, weekSpan } from './denetim'

type TestOn = Parameters<Extract<Parameters<typeof test>[1], (...a: never[]) => unknown>>[1]

const NOW = new Date(2026, 9, 19, 12).getTime()
const RUN = { args: '', origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 80 } }
const paneProps = { title: 'Armada of Claude', isFocused: false, bodyColumns: 80, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }

const report = (span: DenetimReport['span'], urun: number, arac: number): DenetimReport => ({
  span, at: NOW, isFinal: false,
  arac: { tokens: arac, sessions: 1, commits: 0 }, urun: { tokens: urun, sessions: 1, commits: 0 }, diger: { tokens: 0, sessions: 0, commits: 0 },
  lessons: [{ name: 'myapp', newLessons: 1, repeats: 2, promoted: 0, rules: 1, idle: [] }],
  upkeep: { uyari: 0, bilgi: 0, checked: 0, drift: 0, review: 0, arsivTotal: 0, arsivNew: 0 },
})
const VIEW = { week: report(weekSpan(NOW), 62, 38), month: report(monthSpan(NOW), 70, 30) }

/** Atom reads start from `live`; armada's writes land in `live` and the engine afterwards. */
function seedState(on: TestOn, live: Record<string, unknown>) {
  on('ui.render', ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
  on('clock.now', () => ({ value: NOW }))
  const written = new Set<string>()
  on('state.get', { plugin: 'armada' }, async ($, e, next) => {
    const stood = await next(e)
    if (!(e.key in live) || written.has(e.key)) return stood
    return { value: { value: live[e.key], version: (stood as { value: { version: number } }).value.version } }
  })
  on('state.set', { plugin: 'armada' }, async ($, e, next) => {
    const w = e as unknown as { key: string; value: unknown }
    const r = await next(e)
    if ((r as { value?: { isSet?: boolean } }).value?.isSet) {
      live[w.key] = w.value
      written.add(w.key)
    }
    return r
  })
}

const mountPane = ($: Parameters<Extract<Parameters<typeof test>[1], (...a: never[]) => unknown>>[0]) =>
  $.ui.mount({ plugin: 'armada', surface: 'terminal', component: 'Pane', props: paneProps, requestId: 'armada' })

test('no report yet: the pane shows no DENETİM line', async ($, on) => {
  seedState(on, { denetim: null })
  const ui = await mountPane($)
  expect(await ui.find({ type: 'Button', key: 'sec:denetim' })).toBeUndefined()
  expect(await ui.find({ text: /DENETİM/ })).toBeUndefined()
})

test('closed DENETİM section shows the week as its summary; detail opens only on press', async ($, on) => {
  const live: Record<string, unknown> = { denetim: VIEW, openSections: [] }
  seedState(on, live)
  on('env.get', ($, e) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? 'C:/cfg' : undefined }))
  on('store.set', () => ({ value: undefined }))
  on('store.keys', () => ({ value: ['habit:s:a'] }))
  on('store.get', ($, e) => ({ value: e.key === 'habit:s:a' ? { id: 'a', startedAt: NOW - 1000, turns: 3, peakTokens: 140_000, firstTurnTokens: 104_000, autoCompacts: 1, model: 'opus', commands: {} } : undefined }))
  const ui = await mountPane($)
  expect(await ui.find({ text: 'hafta: ürün %62 · araç %38 · tekrar eden ders 2' })).toBeDefined()
  expect(await ui.find({ text: /DENETİM ay/ })).toBeUndefined()
  await ui.press({ key: 'sec:denetim' })
  expect(live.openSections).toEqual(['denetim'])
  expect(await ui.find({ text: /DENETİM ay: ürün %70 · araç %30/ })).toBeDefined()
  expect(await ui.find({ text: /C:\/cfg\/armada\/denetim\/2026-W43\.md/ })).toBeDefined()
  expect(await ui.find({ text: 'K1 ilk tur tabanı ort. 104k · K2 oto-compact/oturum 1.0 (7g, 1 oturum)' })).toBeDefined()
})

test('/denetim falls back to the last report when a new one cannot be written', async ($, on) => {
  seedState(on, { denetim: VIEW })
  on('store.get', () => ({ value: undefined }))
  on('env.get', () => ({ value: undefined }))
  const res = await $.command.run({ command: 'denetim', ...RUN })
  expect(res.text).toMatch(/^DENETİM hafta: ürün %62/)
  expect(res.text).toMatch(/# DENETİM · hafta 2026-W43/)
})
