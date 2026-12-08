import { expect, test } from 'claude-code/testing'

import { EMPTY, parseGpu, parseSample, withGpu, withSample } from './donanimLib'

const paneProps = { title: 'Armada · Donanım', isFocused: false, bodyColumns: 80, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }
const s = parseSample('{"host":"DEV-PC","cpu":93,"disks":[{"s":100,"f":30,"n":"C:"}],"ramFree":1048576,"ramTotal":4194304}', 1)!
const g = parseGpu('NVIDIA GeForce GTX 1050, 40, 3463, 4096, 49')!
const HW = withGpu(withSample(withSample(EMPTY, s), s), g)

for (const surface of ['terminal', 'desktop'] as const) {
  test(`boş durumda "Ölçülüyor" (${surface})`, async $ => {
    const ui = await $.ui.mount({ plugin: 'donanim', surface, component: 'Pane', props: paneProps, requestId: 'donanim' })
    expect(await ui.find({ text: /Ölçülüyor/ })).toBeDefined()
  })

  test(`örnekle tüm satırlar çizilir (${surface})`, async ($, on) => {
    on('state.get', { plugin: 'donanim' }, ($, e, next) => (e.key === 'hw' ? { value: { value: HW, version: 1 } } : next(e)))
    const ui = await $.ui.mount({ plugin: 'donanim', surface, component: 'Pane', props: paneProps, requestId: 'donanim' })
    expect(await ui.find({ text: /DEV-PC · canlı/ })).toBeDefined()
    expect(await ui.find({ text: /%93/ })).toBeDefined()
    expect(await ui.find({ text: /3,0 \/ 4,0 GB/ })).toBeDefined()
    expect(await ui.find({ text: /GTX 1050 · 49°C/ })).toBeDefined()
    expect(await ui.find({ text: /Disk C:/ })).toBeDefined()
    if (surface === 'terminal') expect(await ui.find({ text: /█+░+/ })).toBeDefined()
    else expect(await ui.find({ type: 'Svg' })).toBeDefined()
  })
}

const RUN = { args: '', origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 80 } }

// session.start testte çekirdeksiz çalışmıyor; açılışta açmama kuralı kodda (register'da openPane yok).
test('/donanim paneli elle açar', async ($, on) => {
  const opened: string[] = []
  on('ui.open', ($, e) => { opened.push(e.id); return { value: { isPlaced: true } } })
  // eslint-disable-next-line require-yield
  on('process.spawn', async function* () { throw new Error('örnekleyici yok') })
  const { text } = await $.command.run({ command: 'donanim', ...RUN })
  expect(opened).toEqual(['donanim'])
  expect(text).toMatch(/açıldı/)
  // örnekleyicinin hata kaydı test bitmeden düşsün
  await new Promise(r => (globalThis as unknown as { setTimeout: (f: () => void, ms: number) => void }).setTimeout(() => r(null), 50))
  // nvidia-smi de başlamadı: tek soluk satır
  const ui = await $.ui.mount({ plugin: 'donanim', surface: 'terminal', component: 'Pane', props: paneProps, requestId: 'donanim' })
  expect(await ui.find({ text: /GPU: nvidia-smi yok/ })).toBeDefined()
})

test('GPU okunuyorsa "nvidia-smi yok" satırı çıkmaz', async ($, on) => {
  on('state.get', { plugin: 'donanim' }, ($, e, next) => (e.key === 'hw' ? { value: { value: { ...HW, gpuMissing: true }, version: 1 } } : next(e)))
  const ui = await $.ui.mount({ plugin: 'donanim', surface: 'terminal', component: 'Pane', props: paneProps, requestId: 'donanim' })
  expect(await ui.find({ text: /GTX 1050/ })).toBeDefined()
  expect(await ui.find({ text: /nvidia-smi yok/ })).toBeUndefined()
})
