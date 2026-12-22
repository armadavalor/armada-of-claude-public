import { expect, test } from 'claude-code/testing'

import { appendAutoBlock, renderAutoBlock } from './memory'

type TestFn = Extract<Parameters<typeof test>[2], (...a: never[]) => unknown>
type On = Parameters<TestFn>[1]

const ROOT = 'C:/dev/MyTool'
const OPTIONS = { options: { projects: [`MyTool=${ROOT}`] } }
const RUN = { args: '', origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 80 } }
const MSGS = [{ role: 'user' as const, text: 'we wrote the tests', toolUses: [] }]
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

test('/handoff fallback summary: a throwing model call (usage limit) answers "No summary" and keeps the note', OPTIONS, async ($, on) => {
  const mem: Record<string, unknown> = {}
  fakeHost(on, mem, false)
  on('session.messages', () => ({ value: MSGS }))
  on('model.complete', () => { throw new Error('usage limit reached') })
  const { text } = await $.command.run({ command: 'handoff', ...RUN })
  expect(text).toBe('No summary came back; the note is unchanged.')
  expect(mem['note:mytool']).toBeUndefined()
})

test('session.compact reloads the memory block, so the next prompt carries the HANDOFF written mid-session', OPTIONS, async ($, on) => {
  const mem: Record<string, unknown> = {}
  let handoff = '## Now\nOLD-HANDOFF\n'
  fakeHost(on, mem, true)
  on('fs.list', () => ({ value: [{ name: 'HANDOFF.md' }] as never }))
  on('fs.exists', ($, e) => ({ value: e.path.replaceAll('\\', '/').endsWith('docs/HANDOFF.md') }))
  on('fs.read', () => ({ value: handoff as never }))
  on('session.compact', ($, e) => ({ messages: e.messages }))
  on('prompt.compose', () => ({ sections: [] }))
  const compose = async () => {
    const { sections } = await $.prompt.compose({ model: 'opus', promptModel: 'opus', surfaces: [], tools: [], outputStyle: null, traits: [] })
    return sections.find(s => s.id === 'armada-memory')?.text ?? ''
  }
  // session.start is not raised here (its background refresh outlives the test): the block starts empty.
  expect(await compose()).toBe('')
  await $.session.compact({ trigger: 'auto', messages: MSGS })
  expect(await compose()).toContain('OLD-HANDOFF')
  handoff = '## Now\nNEW-HANDOFF\n'
  await $.session.compact({ trigger: 'manual', messages: MSGS })
  const after = await compose()
  expect(after).toContain('NEW-HANDOFF')
  expect(after).not.toContain('OLD-HANDOFF')
})

test('a subagent compaction leaves the memory block alone', OPTIONS, async ($, on) => {
  fakeHost(on, {}, true)
  on('fs.list', () => ({ value: [{ name: 'HANDOFF.md' }] as never }))
  on('fs.exists', () => ({ value: true }))
  on('fs.read', () => ({ value: '## Now\nSUBAGENT\n' as never }))
  on('session.compact', ($, e) => ({ messages: e.messages }))
  on('prompt.compose', () => ({ sections: [] }))
  await $.session.compact({ trigger: 'auto', agentId: 'a1', messages: MSGS })
  const { sections } = await $.prompt.compose({ model: 'opus', promptModel: 'opus', surfaces: [], tools: [], outputStyle: null, traits: [] })
  expect(sections.some(s => s.id === 'armada-memory')).toBe(false)
})

/** A repo whose sidecar is versioned as $.fs is; `onWrite` runs before each conditional write, as another session would. */
function fakeSidecar(on: On, onWrite: (file: { text: string; version: number }) => void) {
  const file = { text: '', version: 0 }
  const logs: string[] = []
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 1_800_000_000_000 }))
  on('session.cwd', () => ({ value: ROOT }))
  on('session.id', () => ({ value: 'mine' }))
  on('process.run', ($, e) => ({
    value: e.argv.includes('--show-toplevel') ? { ...NO_GIT, exitCode: 0, stdout: ROOT } : e.argv.includes('--git-common-dir') ? { ...NO_GIT, exitCode: 0, stdout: `${ROOT}/.git` } : NO_GIT,
  }))
  const isSidecar = (path: string) => path.includes('armada-handoff-auto')
  on('fs.list', () => ({ value: [{ name: 'HANDOFF.md' }] as never }))
  on('fs.exists', ($, e) => ({ value: isSidecar(e.path) && file.version > 0 }))
  on('fs.stat', () => ({ value: { kind: 'file', size: file.text.length, mtimeMs: 0, isLink: false, version: file.version } }))
  on('fs.read', () => ({ value: file.text as never }))
  on('fs.write', ($, e) => {
    const { text, ifVersion } = e as unknown as { text: string; ifVersion?: number }
    onWrite(file)
    if (ifVersion !== undefined && ifVersion !== file.version) return { value: { isSet: false, version: file.version } } as never
    file.text = text
    file.version += 1
    return { value: ifVersion === undefined ? undefined : { isSet: true, version: file.version } } as never
  })
  on('ui.log', ($, e) => { logs.push(JSON.stringify(e)); return { value: undefined } })
  on('prompt.submit', ($, e) => ({ text: e.text }) as never)
  on('session.compact', ($, e) => ({ messages: e.messages }))
  return { file, logs }
}

const otherBlock = (session: string) => renderAutoBlock({ at: 1_800_000_000_000, reason: 'end', prompts: [`request-${session}`], head: 'abc', dirty: 0, session })

for (const [name, before] of [['a new sidecar', ''], ['an existing sidecar', otherBlock('old')]] as const) {
  test(`auto block: a write by another session in between keeps both blocks (${name})`, OPTIONS, async ($, on) => {
    let isFirst = true
    const { file, logs } = fakeSidecar(on, f => {
      if (!isFirst) return
      isFirst = false
      f.text = appendAutoBlock(f.text || null, otherBlock('another'), 'another')
      f.version += 1
    })
    if (before) { file.text = before; file.version = 1 }
    await $.prompt.submit({ text: 'my own request' } as never)
    await $.session.compact({ trigger: 'manual', messages: MSGS })
    expect(file.text).toContain('request-another')
    expect(file.text).toContain('my own request')
    if (before) expect(file.text).toContain('request-old')
    expect(logs).toEqual([])
  })
}

test('auto block: losing every try is logged, and compaction goes on', OPTIONS, async ($, on) => {
  const { file, logs } = fakeSidecar(on, f => { f.text = otherBlock('another'); f.version += 1 })
  await $.prompt.submit({ text: 'my own request' } as never)
  const { messages } = await $.session.compact({ trigger: 'manual', messages: MSGS })
  expect(messages).toHaveLength(1)
  expect(file.text).toContain('request-another')
  expect(logs.join()).toContain('could not write after')
})
