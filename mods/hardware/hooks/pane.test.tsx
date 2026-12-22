import { expect, test } from 'claude-code/testing'

import { EMPTY, parseGpu, parseSample, withGpu, withSample } from './hardwareLib'

const paneProps = { title: 'Armada · Hardware', isFocused: false, bodyColumns: 80, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }
const s = parseSample('{"host":"DEV-PC","cpu":93,"disks":[{"s":100,"f":30,"n":"C:"}],"ramFree":1048576,"ramTotal":4194304}', 1)!
const g = parseGpu('NVIDIA GeForce GTX 1050, 40, 3463, 4096, 49')!
const HW = withGpu(withSample(withSample(EMPTY, s), s), g)

for (const surface of ['terminal', 'desktop'] as const) {
  test(`shows "Measuring" while empty (${surface})`, async $ => {
    const ui = await $.ui.mount({ plugin: 'hardware', surface, component: 'Pane', props: paneProps, requestId: 'hardware' })
    expect(await ui.find({ text: /Measuring/ })).toBeDefined()
  })

  test(`a sample draws every row (${surface})`, async ($, on) => {
    on('state.get', { plugin: 'hardware' }, ($, e, next) => (e.key === 'hw' ? { value: { value: HW, version: 1 } } : next(e)))
    const ui = await $.ui.mount({ plugin: 'hardware', surface, component: 'Pane', props: paneProps, requestId: 'hardware' })
    expect(await ui.find({ text: /DEV-PC · live/ })).toBeDefined()
    expect(await ui.find({ text: /93%/ })).toBeDefined()
    expect(await ui.find({ text: /3\.0 \/ 4\.0 GB/ })).toBeDefined()
    expect(await ui.find({ text: /GTX 1050 · 49°C/ })).toBeDefined()
    expect(await ui.find({ text: /Disk C:/ })).toBeDefined()
    if (surface === 'terminal') expect(await ui.find({ text: /█+░+/ })).toBeDefined()
    else expect(await ui.find({ type: 'Svg' })).toBeDefined()
  })
}

const RUN = { args: '', origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 80 } }

// session.start does not run here without the engine core; that the panel stays closed at startup shows in the code (its session.start hook has no openPane).
test('/hardware opens the panel by hand', async ($, on) => {
  const opened: string[] = []
  on('ui.open', ($, e) => { opened.push(e.id); return { value: { isPlaced: true } } })
  // eslint-disable-next-line require-yield
  on('process.spawn', async function* () { throw new Error('no sampler') })
  const { text } = await $.command.run({ command: 'hardware', ...RUN })
  expect(opened).toEqual(['hardware'])
  expect(text).toMatch(/opened/)
  // let the sampler's error land before the test ends
  await new Promise(r => (globalThis as unknown as { setTimeout: (f: () => void, ms: number) => void }).setTimeout(() => r(null), 50))
  // nvidia-smi did not start either: one dim row
  const ui = await $.ui.mount({ plugin: 'hardware', surface: 'terminal', component: 'Pane', props: paneProps, requestId: 'hardware' })
  expect(await ui.find({ text: /GPU: nvidia-smi not found/ })).toBeDefined()
})

test('no "nvidia-smi not found" row while the GPU is read', async ($, on) => {
  on('state.get', { plugin: 'hardware' }, ($, e, next) => (e.key === 'hw' ? { value: { value: { ...HW, gpuMissing: true }, version: 1 } } : next(e)))
  const ui = await $.ui.mount({ plugin: 'hardware', surface: 'terminal', component: 'Pane', props: paneProps, requestId: 'hardware' })
  expect(await ui.find({ text: /GTX 1050/ })).toBeDefined()
  expect(await ui.find({ text: /nvidia-smi not found/ })).toBeUndefined()
})
