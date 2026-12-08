import { expect, test } from 'claude-code/testing'

import type { KovanView } from '../types'

const paneProps = { title: 'Armada · Kovan', isFocused: false, bodyColumns: 80, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }
const AT = new Date(2026, 9, 21, 3, 15).getTime()
const VIEW: KovanView = {
  durum: 'CALIS',
  sebep: 'kota tempoda',
  bant: 'Kovan CALIS · 5s %42 · hafta %31 (tempo %35) · #29 · işçi 1',
  olaylar: [{ at: AT, text: 'istem: kovan: tur' }],
  siradaki: ['sabah · her gün 08:30'],
  bekci: [{ ad: 'panel', isOk: false, at: AT, ozet: 'bağlantı reddedildi' }],
  hasConfig: true,
}
const bandProps = { hasSurvey: false, isWorking: false, maxRows: 3, bodyColumns: 80, scroll: { offset: 0, bodyRows: 3 }, view: {} }

for (const surface of ['terminal', 'desktop'] as const) {
  test(`bant metni (${surface})`, async ($, on) => {
    on('state.get', { plugin: 'kovan' }, ($, e, next) => (e.key === 'view' ? { value: { value: VIEW, version: 1 } } : next(e)))
    const ui = await $.ui.mount({ plugin: 'kovan', surface, component: 'AbovePrompt', props: bandProps })
    expect(await ui.find({ text: /Kovan CALIS · 5s %42 · hafta %31 \(tempo %35\) · #29 · işçi 1/ })).toBeDefined()
  })

  test(`panel başlıkları ve satırlar (${surface})`, async ($, on) => {
    on('state.get', { plugin: 'kovan' }, ($, e, next) => (e.key === 'view' ? { value: { value: VIEW, version: 1 } } : next(e)))
    const ui = await $.ui.mount({ plugin: 'kovan', surface, component: 'Pane', props: paneProps, requestId: 'kovan' })
    expect(await ui.find({ text: /Son olaylar/ })).toBeDefined()
    expect(await ui.find({ text: /03:15 istem: kovan: tur/ })).toBeDefined()
    expect(await ui.find({ text: /sabah · her gün 08:30/ })).toBeDefined()
    expect(await ui.find({ text: /düştü panel/ })).toBeDefined()
  })

  test(`boş panel (${surface})`, async $ => {
    const ui = await $.ui.mount({ plugin: 'kovan', surface, component: 'Pane', props: paneProps, requestId: 'kovan' })
    expect(await ui.find({ text: /Henüz olay yok/ })).toBeDefined()
    expect(await ui.find({ text: /kovan.json yok/ })).toBeDefined()
  })
}
