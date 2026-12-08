import { expect, test } from 'claude-code/testing'

import type { ProjectRow, QuotaRow } from '../types'
import type { Suggestion } from './habits'

type TestOn = Parameters<Extract<Parameters<typeof test>[1], (...a: never[]) => unknown>>[1]

const NOW = 1_800_000_000_000
const DAY = 86_400_000
const SURFACES = ['terminal', 'desktop'] as const
const bandProps = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} }
const RUN = { args: '', origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 80 } }

const QUOTAS: QuotaRow[] = [{ provider: 'Claude', windows: [{ label: 'haftalık', percentUsed: 40, resetsAt: NOW + 3.5 * DAY }], asOf: NOW, missing: null }]
const ROWS: ProjectRow[] = [
  { id: 'a', name: 'MyTool', branch: 'main', ahead: 2, behind: 0, dirty: 0, lastCommitAt: 0, lastCommitSubject: '', note: { text: 'testler kaldı', at: NOW, kind: 'devir' }, error: null },
]
const SUGGESTION: Suggestion = { id: 'clear-earlier', text: 'küçük işte opus', applyLabel: '/model sonnet', apply: { kind: 'fill', text: '/model sonnet' } }

/** Atom reads start from `live`; a key armada writes is mirrored into `live` and read from the engine after. */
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

/** armada's $.store, in memory. */
function memoryStore(on: TestOn, mem: Record<string, unknown>) {
  on('store.get', ($, e) => ({ value: mem[e.key] }))
  on('store.set', ($, e) => { mem[e.key] = e.value; return { value: undefined } })
  on('store.delete', ($, e) => { delete mem[e.key]; return { value: undefined } })
  on('store.keys', () => ({ value: Object.keys(mem) }))
}

const paneProps = { title: 'Armada of Claude', isFocused: false, bodyColumns: 80, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }
const mountPane = ($: Parameters<Extract<Parameters<typeof test>[1], (...a: never[]) => unknown>>[0], surface: (typeof SURFACES)[number] = 'terminal') =>
  $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })

for (const surface of SURFACES) {
  test(`the pane shows the suggestion on one line with Uygula and Geç on ${surface}`, async ($, on) => {
    seedState(on, { suggestion: SUGGESTION, quotas: QUOTAS, projects: ROWS })
    const ui = await mountPane($, surface)
    expect(await ui.find({ text: /💡 küçük işte opus/ })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'brief-apply' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'brief-skip' })).toBeDefined()
    expect(await ui.find({ text: /GÜNÜN ÖZETİ/ })).toBeUndefined()
  })

  test(`band: hub pill carries a 💡 mark, no suggestion text on ${surface}`, async ($, on) => {
    seedState(on, { suggestion: SUGGESTION, quotas: QUOTAS, projects: ROWS })
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'AbovePrompt', props: bandProps })
    expect((await ui.find({ type: 'Button', key: 'hub-toggle' }))?.props.label).toBe('⌂ hub 💡')
    expect(await ui.find({ text: /küçük işte|7g kota/ })).toBeUndefined()
  })
}

for (const how of ['uygula', 'gec'] as const) {
  test(`${how === 'uygula' ? 'Uygula fills the prompt' : 'Geç does not act'}, and the rule is snoozed 14 days`, async ($, on) => {
    const live: Record<string, unknown> = { suggestion: SUGGESTION, quotas: QUOTAS, projects: ROWS }
    const fills: string[] = []
    const stored: Record<string, unknown> = {}
    seedState(on, live)
    memoryStore(on, stored)
    on('prompt.fill', ($, e) => { fills.push(e.text); return { isFilled: true } })
    const ui = await mountPane($)
    await ui.press({ key: how === 'uygula' ? 'brief-apply' : 'brief-skip' })
    expect(fills).toEqual(how === 'uygula' ? ['/model sonnet'] : [])
    expect(stored.snooze).toEqual({ 'clear-earlier': { until: NOW + 14 * DAY, how } })
    expect(live.suggestion).toBeNull()
    expect(await ui.find({ type: 'Button', key: 'brief-apply' })).toBeUndefined()
  })
}

test('/oneriler lists suggestions and counters, and the command itself is counted', async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  memoryStore(on, {})
  on('session.id', () => ({ value: 's1' }))
  const first = await $.command.run({ command: 'oneriler', ...RUN })
  expect(first.text).toMatch(/### Öneriler/)
  const second = await $.command.run({ command: 'oneriler', ...RUN })
  expect(second.text).toMatch(/\/oneriler×2/)
})
