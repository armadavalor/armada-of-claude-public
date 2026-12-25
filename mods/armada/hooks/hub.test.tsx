import { expect, mock, test } from 'claude-code/testing'

const NOW = new Date(2026, 9, 19, 12).getTime()
const MINUTE = 60_000
const CONFIGURED = { options: { projects: ['MyTool=C:/dev/MyTool', 'Game=C:/dev/Game'] } }
const paneProps = { title: 'Armada of Claude', isFocused: false, bodyColumns: 100, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }
const bandProps = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} }
const CHECK = JSON.stringify({ version: '1.33', drift: 2, review: 0, items: [{ path: 'a', status: 'kit-newer' }, { path: 'b', status: 'kit-newer' }] })
const LIMITS = [{ kind: 'five_hour', percentUsed: 42, resetsAt: new Date(NOW + 2 * 3_600_000).toISOString() }]

type TestFn = Extract<Parameters<typeof test>[2], (...a: never[]) => unknown>
type On = Parameters<TestFn>[1]
type $T = Parameters<TestFn>[0]
type Host = { isUp?: boolean; store?: Record<string, unknown>; limits?: unknown[]; isHung?: boolean; refused?: string; onKitScan?: () => Promise<{ exitCode: number; stdout: string }>; org?: string; cli?: () => { exitCode: number; stdout: string } }

const localDay = (at: number) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** What one spawned process was for. */
const kindOf = (argv: readonly string[]): string => {
  const line = argv.join(' ')
  if (/install\.ps1/.test(line)) return 'kit'
  if (/app-server/.test(line)) return 'codex'
  if (/claude -p \/usage/.test(line)) return 'cli'
  if (argv[0] === 'agy') return 'agy'
  if (/--days/.test(line)) return 'trend'
  if (/daily-usage/.test(line)) return 'usage'
  return argv[0] === 'git' && /porcelain=v1|--format=%ct/.test(line) ? 'project' : 'other'
}

/** A machine with the kit at C:/kit (1.33 installed), two projects and a hub pane that is up when `isUp`. */
function fakeHost(on: On, host: Host = {}) {
  const clock = mock.clock(on, { now: NOW })
  const runs: string[] = []
  const names: string[] = []
  const pane = { isUp: host.isUp ?? false }
  const mem: Record<string, unknown> = { 'audit:last': localDay(NOW), 'audit:final:2026-W42': true, 'audit:final:2026-09': true, ...host.store }
  on('store.get', ($, e) => ({ value: mem[e.key] }))
  on('store.set', ($, e) => { mem[e.key] = JSON.parse(JSON.stringify(e.value)); return { value: undefined } })
  on('store.delete', ($, e) => { delete mem[e.key]; return { value: undefined } })
  on('store.keys', () => ({ value: Object.keys(mem) }))
  mock.env(on, { CLAUDE_CONFIG_DIR: 'C:/cfg', OS: 'Windows_NT', ...(host.org ? { CLAUDE_CODE_ORGANIZATION_UUID: host.org } : {}) })
  const files: Record<string, string> = {
    'C:/cfg/armada-kit.json': JSON.stringify({ kitPath: 'C:/kit', version: '1.33', installedAt: 'x' }),
    'C:/kit/manifest.json': JSON.stringify({ version: '1.33' }),
  }
  on('fs.exists', ($, e) => ({ value: e.path.replaceAll('\\', '/') in files }))
  on('fs.read', ($, e) => ({ value: files[e.path.replaceAll('\\', '/')] ?? '' }))
  on('fs.list', () => ({ value: [] }))
  on('command.register', ($, e) => {
    if (e.name === host.refused) throw new Error(`"/${e.name}" refused: it is the user's /${e.name}`)
    names.push(e.name)
    return { value: { command: e.name } }
  })
  on('ui.log', () => ({ value: undefined }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: 'C:/dev/MyTool' }))
  on('session.id', () => ({ value: 's1' }))
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('session.usage', () => ({ value: { rateLimits: host.limits ?? LIMITS, context: { tokens: 190_000 } } as never }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.render', ($, e) => { const { Box } = $.ui.resolve(e); return <Box /> })
  on('ui.panes', () => ({ value: pane.isUp ? [{ id: 'armada', title: 'Armada of Claude', isPlaced: true, isShown: true, isFocused: false }] : [] }))
  on('ui.open', () => { pane.isUp = true; return { value: { isPlaced: true } } })
  on('ui.close', () => { pane.isUp = false; return { value: undefined } })
  on('process.run', async ($, e) => {
    const kind = kindOf(e.argv)
    runs.push(kind)
    if (host.isHung) return new Promise<never>(() => {})
    const ok = (stdout: string, exitCode = 0) => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
    if (kind === 'kit') { const r = host.onKitScan ? await host.onKitScan() : { exitCode: 0, stdout: CHECK }; return ok(r.stdout, r.exitCode) }
    if (kind === 'codex') return ok('{"id":2,"result":{"rateLimits":{"primary":{"usedPercent":31,"windowDurationMins":300,"resetsAt":null}}}}')
    if (kind === 'agy') return ok(JSON.stringify({ command: { data: { groups: [{ buckets: [{ window: 'weekly', remaining_fraction: 0.9 }] }] } } }))
    if (kind === 'cli') { const r = host.cli?.() ?? { exitCode: 1, stdout: '' }; return ok(r.stdout, r.exitCode) }
    if (kind === 'trend') return ok(JSON.stringify({ days: [{ date: localDay(NOW - 86_400_000), total: 5e6 }, { date: localDay(NOW), total: 1e6 }] }))
    if (kind === 'usage') return ok(JSON.stringify({ date: localDay(NOW), providers: [{ provider: 'Claude', sessions: [{ id: 'a', input: 0, cacheWrite: 0, cacheRead: 0, output: 3e6, total: 3e6, lastAt: NOW }] }] }))
    if (kind === 'project') return ok(e.argv.includes('log') ? '1790000000\x1ffeat: x' : '## main\n M a.ts')
    return ok('', 1)
  })
  return { clock, runs, names, mem, pane, count: (kind: string) => runs.filter(r => r === kind).length, expensive: () => runs.filter(r => r !== 'other').length }
}

const start = ($: $T) => $.session.start({ cwd: 'C:/dev/MyTool', surface: 'desktop', isInteractive: true })
const mountPane = ($: $T) => $.ui.mount({ plugin: 'armada', surface: 'terminal', component: 'Pane', props: paneProps, requestId: 'armada' })
const pressHub = async ($: $T) => {
  const band = await $.ui.mount({ plugin: 'armada', surface: 'desktop', component: 'AbovePrompt', props: bandProps })
  await band.press({ key: 'hub-toggle' })
}

for (const [name, onKitScan] of [
  ['throws', async () => { throw new Error('no powershell') }],
  ['prints nothing', async () => ({ exitCode: 1, stdout: '' })],
  ['never answers', () => new Promise<never>(() => {})],
] as const) {
  test(`the kit version shows although the PowerShell scan ${name}`, CONFIGURED, async ($, on) => {
    const { clock } = fakeHost(on, { onKitScan })
    await start($)
    await clock.settle()
    const ui = await mountPane($)
    expect(await ui.find({ text: /v1\.33/ })).toBeDefined()
  })
}

test('the drift scan lands after the version and keeps it', CONFIGURED, async ($, on) => {
  let answer: (r: { exitCode: number; stdout: string }) => void = () => {}
  const h = fakeHost(on, { isUp: true, onKitScan: () => new Promise(r => { answer = r }) })
  await start($)
  await h.clock.settle()
  const ui = await mountPane($)
  expect(await ui.find({ text: /v1\.33/ })).toBeDefined()
  await ui.press({ key: 'sec:kit' })
  expect(await ui.find({ text: /updated in the kit/ })).toBeUndefined()
  answer({ exitCode: 0, stdout: CHECK })
  await h.clock.settle()
  expect(await ui.find({ text: /2 files updated in the kit/ })).toBeDefined()
  expect(await ui.find({ text: /v1\.33/ })).toBeDefined()
})

test('with the hub closed neither start nor an hour of ticks spawns an expensive process', CONFIGURED, async ($, on) => {
  const h = fakeHost(on)
  await start($)
  await h.clock.settle()
  await h.clock.advance(60 * MINUTE)
  expect(h.expensive()).toBe(0)
})

test('opening the hub reads each source once; reopening uses the shared values', CONFIGURED, async ($, on) => {
  const h = fakeHost(on)
  await start($)
  await h.clock.settle()
  await pressHub($)
  await h.clock.settle()
  expect([...h.runs].filter(r => r !== 'other').sort()).toEqual(['agy', 'codex', 'kit', 'project', 'project', 'project', 'project', 'trend', 'usage'])
  h.runs.length = 0
  await pressHub($)
  await pressHub($)
  await h.clock.settle()
  expect(h.pane.isUp).toBe(true)
  expect(h.expensive()).toBe(0)
})

test('an open hub reads the quick sources on each tick, the slow ones when they are old', CONFIGURED, async ($, on) => {
  const h = fakeHost(on, { isUp: true })
  await start($)
  await h.clock.settle()
  h.runs.length = 0
  await h.clock.advance(5 * MINUTE)
  expect([...new Set(h.runs)].sort()).toEqual(['codex', 'project'])
  await h.clock.advance(55 * MINUTE)
  expect(h.count('kit')).toBeLessThanOrEqual(2)
  expect(h.count('agy')).toBeLessThanOrEqual(4)
  expect(h.count('usage')).toBeLessThanOrEqual(6)
  expect(h.count('trend')).toBe(0)
})

test('last known values draw while every new read still hangs', CONFIGURED, async ($, on) => {
  const signature = 'mytool=C:/dev/MyTool|game=C:/dev/Game'
  const row = { id: 'mytool', name: 'MyTool', branch: 'main', ahead: 0, behind: 0, dirty: 4, lastCommitAt: NOW, lastCommitSubject: '', note: null, error: null }
  const old = NOW - 60 * MINUTE
  const h = fakeHost(on, { isUp: true, isHung: true, store: {
    'cache:projects': { at: old, value: { signature, rows: [row] } },
    'cache:codex': { at: old, value: { provider: 'Codex', windows: [{ label: '5-hour', percentUsed: 64, resetsAt: null }], asOf: old, missing: null } },
    'cache:usage': { at: old, value: { date: localDay(NOW), at: old, providers: [{ provider: 'Claude', missing: null, sessions: [{ id: 'a', title: '', project: '', model: '', input: 0, cacheWrite: 0, cacheRead: 0, output: 7e6, total: 7e6, lastAt: old }] }] } },
  } })
  await start($)
  await h.clock.settle()
  const ui = await mountPane($)
  expect(await ui.find({ key: 'card:projects', text: /MyTool.*4 changed/ })).toBeDefined()
  expect(await ui.find({ key: 'card:quota:Codex', text: /64%/ })).toBeDefined()
  expect(await ui.find({ key: 'card:spend', text: /7M/ })).toBeDefined()
  expect(await ui.find({ text: /refreshing…/ })).toBeDefined()
})

test("yesterday's spend is not drawn as today's", CONFIGURED, async ($, on) => {
  const h = fakeHost(on, { isUp: true, store: { 'cache:usage': { at: NOW - 1000, value: { date: localDay(NOW - 86_400_000), at: 0, providers: [] } } } })
  await start($)
  await h.clock.settle()
  expect(h.count('usage')).toBe(1)
  expect(await (await mountPane($)).find({ key: 'card:spend', text: /3M/ })).toBeDefined()
})

test('↻ and install.ps1 run by a tool force the kit scan; a scan under way is not doubled, one more runs after it', CONFIGURED, async ($, on) => {
  const answers: (() => void)[] = []
  const h = fakeHost(on, { onKitScan: () => new Promise(r => { answers.push(() => r({ exitCode: 0, stdout: CHECK })) }) })
  on('tool.call', () => ({ result: {} }))
  await start($)
  await h.clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'pwsh install.ps1 -Sync' })
  await h.clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'pwsh install.ps1' })
  await $.tool.call({ tool: 'Bash', command: 'pwsh install.ps1' })
  await h.clock.settle()
  expect(h.count('kit')).toBe(1)
  answers[0]?.()
  await h.clock.settle()
  expect(h.count('kit')).toBe(2)
  answers[1]?.()
  await h.clock.settle()
  expect(h.count('kit')).toBe(2)
})

test('an idle session takes the newer Claude numbers another session stored', CONFIGURED, async ($, on) => {
  const h = fakeHost(on)
  await start($)
  await h.clock.settle()
  h.mem.claudeLimits = { limits: [{ ...LIMITS[0], percentUsed: 91 }], at: NOW + MINUTE }
  await h.clock.advance(5 * MINUTE)
  expect((h.mem.claudeLimits as { limits: { percentUsed: number }[] }).limits[0]?.percentUsed).toBe(91)
  expect(await (await mountPane($)).find({ text: '91%' })).toBeDefined()
})

test('no context warning, even where an older version stored contextWarn: true', CONFIGURED, async ($, on) => {
  const h = fakeHost(on, { store: { prefs: { contextWarn: true } } })
  on('turn.complete', ($, e) => ({ text: e.answer }))
  await start($)
  await $.turn.complete({ answer: 'done', isAborted: false } as never)
  await h.clock.settle()
  const band = await $.ui.mount({ plugin: 'armada', surface: 'terminal', component: 'AbovePrompt', props: bandProps })
  expect(await band.find({ text: /150k|compact/i })).toBeUndefined()
  expect(await band.find({ key: 'hub-toggle' })).toBeDefined()
})

test("a command name the person's own skill holds costs that command only, not the whole start", CONFIGURED, async ($, on) => {
  const h = fakeHost(on, { refused: 'brake' })
  await start($)
  await h.clock.settle()
  expect(h.names).toContain('audit')
  const ui = await mountPane($)
  expect(await ui.find({ text: /v1\.33/ })).toBeDefined()
  // The timer runs too: it picks up what another session stored.
  h.mem.claudeLimits = { limits: [{ ...LIMITS[0], percentUsed: 77 }], at: NOW }
  await h.clock.advance(5 * MINUTE)
  expect(await ui.find({ text: '77%' })).toBeDefined()
})

const cliUsage = (usage: string) => ({ exitCode: 0, stdout: JSON.stringify({ plan: 'team', at: NOW, usage }) })
const CLI_CARD = 'card:quota:Claude CLI'

test('the CLI account gets its own card; the main card and its cache stay on the session account', CONFIGURED, async ($, on) => {
  const h = fakeHost(on, { isUp: true, org: 'org-a', store: { claudeLimits: { limits: [{ ...LIMITS[0], percentUsed: 99 }], at: NOW } },
    cli: () => cliUsage('Current session: 6% used · resets Oct 19, 3pm (X)\nCurrent week (all models): 13% used · resets Oct 23, 7am (X)') })
  await start($)
  await h.clock.settle()
  const ui = await mountPane($)
  for (const text of [/Claude CLI · Team/, /6%/, /13%/, /Fri 07:00/, /read: just now/]) expect(await ui.find({ key: CLI_CARD, text })).toBeDefined()
  expect(await ui.find({ key: 'card:quota:Claude', text: /42%/ })).toBeDefined()
  expect(Object.keys(h.mem)).toContain('claudeLimits:org-a')
  await h.clock.advance(60 * MINUTE)
  expect(h.count('cli')).toBeLessThanOrEqual(5)
})

test('no second account, no CLI card; one that signed out goes away; unreadable usage says so', CONFIGURED, async ($, on) => {
  let answer = cliUsage('new wording')
  const h = fakeHost(on, { isUp: true, org: 'org-a', cli: () => answer })
  await start($)
  await h.clock.settle()
  const ui = await mountPane($)
  expect(await ui.find({ key: CLI_CARD, text: /could not read/ })).toBeDefined()
  answer = { exitCode: 0, stdout: '{}' }
  await ui.press({ key: 'refresh' })
  await h.clock.settle()
  expect(await ui.find({ key: CLI_CARD })).toBeUndefined()
  expect(await ui.find({ key: 'card:quota:Claude' })).toBeDefined()
})

test("another account's cached row is not drawn here, and a window past its reset shows no number", CONFIGURED, async ($, on) => {
  const row = (percentUsed: number) => ({ row: { provider: 'Claude CLI', asOf: NOW - 20 * MINUTE, missing: null, windows: [{ label: '5-hour', percentUsed, resetsAt: NOW - MINUTE }] } })
  const h = fakeHost(on, { isUp: true, org: 'org-b', store: { 'cache:claude-cli:org-a': { at: NOW, value: row(91) }, 'cache:claude-cli:org-b': { at: NOW - 60 * MINUTE, value: row(73) } } })
  await start($)
  await h.clock.settle()
  const ui = await mountPane($)
  expect(h.count('cli')).toBe(1)
  expect(await ui.find({ key: CLI_CARD, text: /has reset/ })).toBeDefined()
  for (const text of [/91/, /73/]) expect(await ui.find({ key: CLI_CARD, text })).toBeUndefined()
})

test('a terminal session (the app names no account) never reads the CLI account', CONFIGURED, async ($, on) => {
  const h = fakeHost(on, { isUp: true })
  await start($)
  await h.clock.settle()
  expect(h.count('cli')).toBe(0)
  expect(await (await mountPane($)).find({ key: CLI_CARD })).toBeUndefined()
})
