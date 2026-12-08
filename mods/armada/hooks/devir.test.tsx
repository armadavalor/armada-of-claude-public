import { expect, test } from 'claude-code/testing'

type TestFn = Extract<Parameters<typeof test>[2], (...a: never[]) => unknown>
type On = Parameters<TestFn>[1]

const ROOT = 'C:/dev/MyTool'
const OPTIONS = { options: { projects: [`MyTool=${ROOT}`] } }
const RUN = { args: '', origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 80 } }
const MSGS = [{ role: 'user' as const, text: 'testleri yazdık', toolUses: [] }]
const NO_GIT = { exitCode: 1, stdout: '', stderr: 'no git', isStdoutTruncated: false, isStderrTruncated: false }

/** armada's host in memory: store, clock, cwd; `git rev-parse --show-toplevel` answers ROOT only when `isRepo`. */
function fakeHost(on: On, mem: Record<string, unknown>, isRepo: boolean) {
  on('store.get', ($, e) => ({ value: mem[e.key] }))
  on('store.set', ($, e) => { mem[e.key] = e.value; return { value: undefined } })
  on('store.delete', ($, e) => { delete mem[e.key]; return { value: undefined } })
  on('store.keys', () => ({ value: Object.keys(mem) }))
  on('clock.now', () => ({ value: 1_800_000_000_000 }))
  on('session.cwd', () => ({ value: ROOT }))
  on('process.run', ($, e) => ({
    value: isRepo && e.argv.includes('--show-toplevel') ? { ...NO_GIT, exitCode: 0, stdout: ROOT } : NO_GIT,
  }))
}

test('/devir fallback summary: a throwing model call (usage limit) answers "Özet alınamadı" and keeps the note', OPTIONS, async ($, on) => {
  const mem: Record<string, unknown> = {}
  fakeHost(on, mem, false)
  on('session.messages', () => ({ value: MSGS }))
  on('model.complete', () => { throw new Error('usage limit reached') })
  const { text } = await $.command.run({ command: 'devir', ...RUN })
  expect(text).toBe('Özet alınamadı; not değişmedi.')
  expect(mem['note:mytool']).toBeUndefined()
})

test('session.compact reloads the memory block, so the next prompt carries the DEVIR written mid-session', OPTIONS, async ($, on) => {
  const mem: Record<string, unknown> = {}
  let devir = '## Şu an\nESKI-DEVIR\n'
  fakeHost(on, mem, true)
  on('fs.list', () => ({ value: [{ name: 'DEVIR.md' }] as never }))
  on('fs.exists', ($, e) => ({ value: e.path.replaceAll('\\', '/').endsWith('docs/DEVIR.md') }))
  on('fs.read', () => ({ value: devir as never }))
  on('session.compact', ($, e) => ({ messages: e.messages }))
  on('prompt.compose', () => ({ sections: [] }))
  const compose = async () => {
    const { sections } = await $.prompt.compose({ model: 'opus', promptModel: 'opus', surfaces: [], tools: [], outputStyle: null, traits: [] })
    return sections.find(s => s.id === 'armada-memory')?.text ?? ''
  }
  // session.start is not raised here (its background refresh outlives the test): the block starts empty.
  expect(await compose()).toBe('')
  await $.session.compact({ trigger: 'auto', messages: MSGS })
  expect(await compose()).toContain('ESKI-DEVIR')
  devir = '## Şu an\nYENI-DEVIR\n'
  await $.session.compact({ trigger: 'manual', messages: MSGS })
  const after = await compose()
  expect(after).toContain('YENI-DEVIR')
  expect(after).not.toContain('ESKI-DEVIR')
})

test('a subagent compaction leaves the memory block alone', OPTIONS, async ($, on) => {
  fakeHost(on, {}, true)
  on('fs.list', () => ({ value: [{ name: 'DEVIR.md' }] as never }))
  on('fs.exists', () => ({ value: true }))
  on('fs.read', () => ({ value: '## Şu an\nALT-AJAN\n' as never }))
  on('session.compact', ($, e) => ({ messages: e.messages }))
  on('prompt.compose', () => ({ sections: [] }))
  await $.session.compact({ trigger: 'auto', agentId: 'a1', messages: MSGS })
  const { sections } = await $.prompt.compose({ model: 'opus', promptModel: 'opus', surfaces: [], tools: [], outputStyle: null, traits: [] })
  expect(sections.some(s => s.id === 'armada-memory')).toBe(false)
})
