import { expect, test } from 'claude-code/testing'

const paneProps = { title: 'Armada of Claude', isFocused: false, bodyColumns: 80, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }
const KIT_STATE = JSON.stringify({ kitPath: 'C:/kit', version: '1.0' })

type TestFn = Extract<Parameters<typeof test>[2], (...a: never[]) => unknown>
type On = Parameters<TestFn>[1]
type Call = { argv: readonly string[]; timeoutMs?: number }

/** A kit at C:/kit; `porcelain` is what `git status --porcelain` prints there. */
function fakeKit(on: On, porcelain: string, platform: 'windows' | 'macos' = 'windows') {
  const calls: Call[] = []
  const toasts: string[] = []
  on('env.get', ($, e) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? 'C:/cfg' : e.name === 'OS' && platform === 'windows' ? 'Windows_NT' : undefined }))
  on('fs.exists', ($, e) => ({ value: e.path.replaceAll('\\', '/') === 'C:/cfg/armada-kit.json' }))
  on('fs.read', ($, e) => ({ value: e.path.replaceAll('\\', '/') === 'C:/cfg/armada-kit.json' ? KIT_STATE : '' }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 1_800_000_000_000 }))
  on('ui.toast', ($, e) => { toasts.push(e.text); return { value: undefined } })
  on('process.run', ($, e) => {
    calls.push({ argv: e.argv, timeoutMs: e.init?.timeoutMs })
    const isStatus = e.argv.includes('status') && e.argv.includes('--porcelain')
    return { value: { exitCode: 0, stdout: isStatus ? porcelain : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  return { calls, toasts }
}

const settle = async (isDone: () => boolean) => {
  for (let i = 0; i < 100 && !isDone(); i += 1) await new Promise(r => setTimeout(r, 10))
}

const pressUpdate = async ($: Parameters<TestFn>[0]) => {
  const ui = await $.ui.mount({ plugin: 'armada', surface: 'terminal', component: 'Pane', props: paneProps, requestId: 'armada' })
  await ui.press({ key: 'kit-update' })
}

test('⬆ Kiti güncelle passes the long install timeout to install.ps1', async ($, on) => {
  const { calls, toasts } = fakeKit(on, '')
  await pressUpdate($)
  await settle(() => toasts.some(t => t.startsWith('Kit güncellendi')))
  const install = calls.find(c => c.argv.includes('-SkipResearch'))
  expect(install?.timeoutMs).toBe(180_000)
  expect(install?.argv[0]).toBe('powershell')
  expect(calls.some(c => c.argv.includes('pull'))).toBe(true)
})

test('⬆ Kiti güncelle runs install.ps1 with pwsh on macOS', async ($, on) => {
  const { calls, toasts } = fakeKit(on, '', 'macos')
  await pressUpdate($)
  await settle(() => toasts.some(t => t.startsWith('Kit güncellendi')))
  expect(calls.find(c => c.argv.includes('-SkipResearch'))?.argv[0]).toBe('pwsh')
})

test('⬆ Kiti güncelle refuses to pull over uncommitted kit changes and lists them', async ($, on) => {
  const { calls, toasts } = fakeKit(on, ' M install.ps1\n?? notes.md')
  await pressUpdate($)
  await settle(() => toasts.some(t => t.includes('önce commit et')))
  expect(toasts.find(t => t.includes('önce commit et'))).toBe("Kitte commit'lenmemiş değişiklik var, önce commit et: install.ps1, notes.md")
  expect(calls.some(c => c.argv.includes('pull'))).toBe(false)
  expect(calls.some(c => c.argv.includes('-SkipResearch'))).toBe(false)
})
