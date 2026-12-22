import { expect, test } from 'claude-code/testing'

const paneProps = { title: 'Armada of Claude', isFocused: false, bodyColumns: 80, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }
const OPTIONS = { options: { projects: ['MyTool=C:/dev/MyTool'] } }

type TestFn = Extract<Parameters<typeof test>[2], (...a: never[]) => unknown>
type On = Parameters<TestFn>[1]

/** armada's $.store in memory; the project folders in `exists` are the ones that "exist". */
function fakeHost(on: On, mem: Record<string, unknown>, exists: string[], answer = 'Remove') {
  on('store.get', ($, e) => ({ value: mem[e.key] }))
  on('store.set', ($, e) => { mem[e.key] = e.value; return { value: undefined } })
  on('store.delete', ($, e) => { delete mem[e.key]; return { value: undefined } })
  on('store.keys', () => ({ value: Object.keys(mem) }))
  on('fs.exists', ($, e) => ({ value: exists.includes(e.path.replaceAll('\\', '/')) }))
  on('clock.now', () => ({ value: 1_800_000_000_000 }))
  on('state.get', { plugin: 'armada' }, ($, e, next) =>
    e.key === 'openSections' ? { value: { value: ['projects'], version: 1 } } : next(e),
  )
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: 'no git', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('tool.call', ($, e) => e.tool === 'AskUserQuestion'
    ? { result: { answers: { [(e as { questions?: { question: string }[] }).questions?.[0]?.question ?? '']: answer } } }
    : { deny: 'unexpected tool' })
}

const mount = ($: Parameters<TestFn>[0]) =>
  $.ui.mount({ plugin: 'armada', surface: 'terminal', component: 'Pane', props: paneProps, requestId: 'armada' })

test('add form takes Name=Path, shows the project, and keeps it in the store', OPTIONS, async ($, on) => {
  const mem: Record<string, unknown> = {}
  fakeHost(on, mem, ['D:/game'])
  const ui = await mount($)
  await ui.press({ key: 'proj-add' })
  await ui.input({ key: 'proj-add-input', text: 'Game=D:/game' })
  expect(mem.projectsAdded).toEqual(['Game=D:/game'])
  expect(await ui.find({ type: 'Button', key: 'proj:game' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'proj-add' })).toBeDefined()
})

test('a stored added project is in the card after a new mount', OPTIONS, async ($, on) => {
  fakeHost(on, { projectsAdded: ['Game=D:/game'] }, ['D:/game'])
  const ui = await mount($)
  await ui.press({ key: 'refresh' })
  expect(await ui.find({ type: 'Button', key: 'proj:game' })).toBeDefined()
})

for (const [name, text, error] of [
  ['bad format', 'Game', /Name=Path/],
  ['missing path', 'Game=D:/missing', /path not found/i],
  ['duplicate id', 'mytool=C:/dev/MyTool', /already/i],
] as const) {
  test(`add shows one error line for ${name} and saves nothing`, OPTIONS, async ($, on) => {
    const mem: Record<string, unknown> = {}
    fakeHost(on, mem, ['C:/dev/MyTool'])
    const ui = await mount($)
    await ui.press({ key: 'proj-add' })
    await ui.input({ key: 'proj-add-input', text })
    expect(await ui.find({ text: error })).toBeDefined()
    expect(mem.projectsAdded).toBeUndefined()
  })
}

test('remove of an added project drops it from projectsAdded after confirmation', OPTIONS, async ($, on) => {
  const mem: Record<string, unknown> = { projectsAdded: ['Game=D:/game'] }
  fakeHost(on, mem, ['D:/game'])
  const ui = await mount($)
  await ui.press({ key: 'refresh' })
  await ui.press({ key: 'proj:game' })
  await ui.press({ key: 'proj-rm:game' })
  expect(mem.projectsAdded).toEqual([])
  expect(await ui.find({ type: 'Button', key: 'proj:game' })).toBeUndefined()
})

test('remove of an option project hides its id and keeps it gone', OPTIONS, async ($, on) => {
  const mem: Record<string, unknown> = {}
  fakeHost(on, mem, [])
  const ui = await mount($)
  await ui.press({ key: 'refresh' })
  await ui.press({ key: 'proj:mytool' })
  await ui.press({ key: 'proj-rm:mytool' })
  expect(mem.projectsHidden).toEqual(['mytool'])
  await ui.press({ key: 'refresh' })
  expect(await ui.find({ type: 'Button', key: 'proj:mytool' })).toBeUndefined()
})

test('cancelling the confirmation keeps the project', OPTIONS, async ($, on) => {
  const mem: Record<string, unknown> = {}
  fakeHost(on, mem, [], 'Cancel')
  const ui = await mount($)
  await ui.press({ key: 'refresh' })
  await ui.press({ key: 'proj:mytool' })
  await ui.press({ key: 'proj-rm:mytool' })
  expect(mem.projectsHidden).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'proj:mytool' })).toBeDefined()
})

test('re-adding a hidden option project un-hides it', OPTIONS, async ($, on) => {
  const mem: Record<string, unknown> = { projectsHidden: ['mytool'] }
  fakeHost(on, mem, ['C:/dev/MyTool'])
  const ui = await mount($)
  await ui.press({ key: 'proj-add' })
  await ui.input({ key: 'proj-add-input', text: 'MyTool=C:/dev/MyTool' })
  expect(mem.projectsHidden).toEqual([])
  expect(await ui.find({ type: 'Button', key: 'proj:mytool' })).toBeDefined()
})
