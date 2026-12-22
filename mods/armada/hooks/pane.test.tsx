import { expect, test } from 'claude-code/testing'

import type { ProjectRow, QuotaRow } from '../types'

const NOW = 1_800_000_000_000
const HOUR = 3_600_000
const SURFACES = ['terminal', 'desktop'] as const

const paneProps = {
  title: 'Armada of Claude',
  isFocused: false,
  bodyColumns: 80,
  placement: 'dock' as const,
  scroll: { offset: 0, bodyRows: 40 },
  view: {},
}

const QUOTAS: QuotaRow[] = [
  { provider: 'Claude', windows: [{ label: '5-hour', percentUsed: 72, resetsAt: NOW + HOUR }], asOf: NOW, missing: null },
  { provider: 'Codex', windows: [{ label: '5-hour', percentUsed: 31, resetsAt: NOW + HOUR }], asOf: NOW, missing: null },
  { provider: 'Antigravity', windows: [], asOf: null, missing: 'no local quota source' },
]

const ROWS: ProjectRow[] = [
  { id: 'a', name: 'MyTool', branch: 'main', ahead: 1, behind: 0, dirty: 3, lastCommitAt: NOW - 2 * HOUR, lastCommitSubject: 'feat: x', note: { text: 'tests are left', at: NOW, kind: 'handoff' }, error: null },
  { id: 'b', name: 'Game', branch: '?', ahead: 0, behind: 0, dirty: 0, lastCommitAt: 0, lastCommitSubject: '', note: null, error: 'not a git repo' },
]

const KIT = { version: '2026.10.2', installed: '2026.10.1', drift: 0, review: 0 }
const OPEN_ALL = ['kit', 'audit']
const SEEDED: Record<string, unknown> = { projects: ROWS, quotas: QUOTAS, refreshedAt: NOW, kitStatus: KIT, openSections: OPEN_ALL }
const HELP_SEEDED: Record<string, unknown> = { ...SEEDED, openSections: [...OPEN_ALL, 'help'] }
const CONFIGURED = { options: { projects: ['MyTool=C:/dev/MyTool', 'Game=C:/dev/Game'] } }

for (const surface of SURFACES) {
  test(`pane draws loading state on ${surface}`, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ key: 'header', text: /armada of Claude/ })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'refresh' })).toBeDefined()
    // A hotkey draws a keycap on the desktop: only the terminal gets them.
    expect((await ui.find({ type: 'Button', key: 'sec:help' }))?.props.hotkey).toBe(surface === 'terminal' ? 'k' : undefined)
    expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props.hotkey).toBe(surface === 'terminal' ? 'r' : undefined)
    expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props.label).toBe('refresh')
    expect((await ui.find({ type: 'Button', key: 'sec:help' }))?.props.label).toBe('Commands')
    expect(await ui.find({ key: 'card:projects', text: /no projects/ })).toBeDefined()
  })

  test(`pane shows the command guide when toggled open on ${surface}`, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in HELP_SEEDED ? { value: { value: HELP_SEEDED[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ key: 'card:help' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'cmd:/check' })).toBeDefined()
  })

  test(`pane draws quotas and project cards on ${surface}`, CONFIGURED, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in SEEDED ? { value: { value: SEEDED[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ key: 'card:quota:Claude', text: /72%/ })).toBeDefined()
    expect(await ui.find({ key: 'card:quota:Codex', text: /31%/ })).toBeDefined()
    // A provider without a source takes no room.
    expect(await ui.find({ text: /antigravity|local quota source/i })).toBeUndefined()
    expect(await ui.find({ text: 'MyTool' })).toBeDefined()
    expect(await ui.find({ text: '3 changed' })).toBeDefined()
    expect(await ui.find({ text: 'not a git repo' })).toBeDefined()
    // Collapsed by default: one summary row, no note or commit detail.
    expect(await ui.find({ text: /tests are left/ })).toBeUndefined()
    expect(await ui.find({ text: /Last commit/ })).toBeUndefined()
    expect(await ui.find({ text: /v2026.10.1/ })).toBeDefined()
    expect(await ui.find({ text: /2026\.10\.2 is ready, this machine has 2026\.10\.1/ })).toBeDefined()
  })

  test(`project row opens and closes its detail on ${surface}`, CONFIGURED, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in SEEDED ? { value: { value: SEEDED[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    await ui.press({ key: 'proj:a' })
    expect(await ui.find({ text: /Last commit 2h ago: feat: x/ })).toBeDefined()
    expect(await ui.find({ text: /tests are left/ })).toBeDefined()
    // On the desktop the open row has a key of its own, so the app cannot give it the focus back.
    await ui.press({ key: surface === 'terminal' ? 'proj:a' : 'proj:a:open' })
    expect(await ui.find({ text: /tests are left/ })).toBeUndefined()
  })

}

const bandProps = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} }

for (const surface of SURFACES) {
  test(`band above the prompt draws the hub toggle on ${surface}`, async ($, on) => {
    on('ui.render', ($, e) => {
      const { Box } = $.ui.resolve(e)
      return <Box />
    })
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'AbovePrompt', props: bandProps })
    expect(await ui.find({ type: 'Button', key: 'hub-toggle' })).toBeDefined()
  })

  test(`hub toggle reads open when the pane is up on ${surface}`, async ($, on) => {
    on('ui.render', ($, e) => {
      const { Box } = $.ui.resolve(e)
      return <Box />
    })
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key === 'hubOpen' ? { value: { value: true, version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'AbovePrompt', props: bandProps })
    expect(await ui.find({ text: /⌂ hub ×/ })).toBeDefined()
  })
}

test('hub button reopens an open-but-undrawn pane instead of closing it', async ($, on) => {
  const closed: string[] = []
  const opened: string[] = []
  on('ui.render', ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
  on('ui.panes', () => ({ value: [{ id: 'armada', title: 'Armada of Claude', isPlaced: false }] as never }))
  on('ui.close', ($, e) => { closed.push(e.id); return { value: undefined } })
  on('ui.open', ($, e) => { opened.push(e.id); return { value: { isPlaced: true } } })
  const ui = await $.ui.mount({ plugin: 'armada', surface: 'desktop', component: 'AbovePrompt', props: bandProps })
  await ui.press({ key: 'hub-toggle' })
  expect(closed).toEqual([])
  expect(opened).toEqual(['armada'])
})

test('tempo button writes the flag when on, removes it when off', async ($, on) => {
  let flag = false
  const writes: string[] = []
  const runs: string[][] = []
  on('clock.now', () => ({ value: NOW }))
  on('env.get', ($, e) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? 'C:/cfg' : undefined }))
  on('fs.exists', ($, e) => ({ value: /armada[\\/]tempo-off$/.test(e.path) ? flag : false }))
  on('fs.write', ($, e) => { writes.push(e.path.replaceAll('\\', '/')); flag = true; return { value: undefined } })
  on('process.run', ($, e) => { runs.push([...e.argv]); flag = false; return { value: { exitCode: 0, stdout: '', stderr: '' } as never } })
  const ui = await $.ui.mount({ plugin: 'armada', surface: 'desktop', component: 'AbovePrompt', props: bandProps })
  expect((await ui.find({ type: 'Button', key: 'tempo-toggle' }))?.props.label).toBe('tempo on')
  const label = async () => (await ui.find({ type: 'Button', key: 'tempo-toggle' }))?.props.label
  await ui.press({ key: 'tempo-toggle' })
  expect(writes).toEqual(['C:/cfg/armada/tempo-off'])
  expect(await label()).toBe('tempo off')
  await ui.press({ key: 'tempo-toggle' })
  expect(runs.some(a => a.join(' ').replaceAll('\\', '/').includes("Remove-Item -LiteralPath 'C:/cfg/armada/tempo-off'"))).toBe(true)
  expect((await ui.find({ type: 'Button', key: 'tempo-toggle' }))?.props.label).toBe('tempo on')
})

test('/hub closes the hub pane when it is up', async ($, on) => {
  const closed: string[] = []
  on('ui.panes', () => ({ value: [{ id: 'armada', title: 'Armada of Claude', isPlaced: true }] as never }))
  on('ui.close', ($, e) => { closed.push(e.id); return { value: undefined } })
  const { text } = await $.command.run({ command: 'hub', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  expect(closed).toEqual(['armada'])
  expect(text).toMatch(/Hub panel closed/)
})

const USAGE = {
  date: '2026-10-19',
  at: NOW,
  providers: [
    { provider: 'Claude', missing: null, sessions: [
      { id: 's1', title: 'Panel work', project: 'Opt', model: 'claude-opus-5-5', input: 10, cacheWrite: 1_000, cacheRead: 2_000_000, output: 50_000, total: 2_051_010, lastAt: NOW - HOUR },
    ] },
    { provider: 'Codex', missing: null, sessions: [
      { id: 'c1', title: 'tests', project: 'Game', model: 'gpt-6-sol', input: 0, cacheWrite: 0, cacheRead: 0, output: 948_990, total: 948_990, lastAt: NOW },
    ] },
    { provider: 'Antigravity', missing: 'no local usage record', sessions: [] },
  ],
}

for (const surface of SURFACES) {
  test(`pane shows daily spend, sessions behind a press on ${surface}`, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    const seeded: Record<string, unknown> = { ...SEEDED, dailyUsage: USAGE, openUsage: ['Claude'] }
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in seeded ? { value: { value: seeded[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ key: 'card:spend', text: /3M/ })).toBeDefined()
    expect(await ui.find({ text: 'Claude 2.05M' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'use:Claude' })).toBeDefined()
    // Claude is open: its session line shows; Codex is closed.
    expect(await ui.find({ text: /Panel work/ })).toBeDefined()
    expect(await ui.find({ key: 'session:c1' })).toBeUndefined()
    expect(await ui.find({ text: /antigravity/i })).toBeUndefined()
  })
}

const DAY = 24 * HOUR
const WEEKLY_QUOTAS: QuotaRow[] = [
  { provider: 'Claude', windows: [{ label: '5-hour', percentUsed: 72, resetsAt: NOW + HOUR }, { label: 'weekly', percentUsed: 58, resetsAt: NOW + 3.5 * DAY }], asOf: NOW, missing: null },
]

for (const surface of SURFACES) {
  test(`overview with tempo state and marker draw on ${surface}`, CONFIGURED, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    const seeded: Record<string, unknown> = { ...SEEDED, quotas: WEEKLY_QUOTAS }
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in seeded ? { value: { value: seeded[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ text: /caution · expected 50%/ })).toBeDefined()
    expect(await ui.find({ key: 'win:weekly', text: /Week.*58%/ })).toBeDefined()
  })

  test(`empty state is a calm line on ${surface}`, CONFIGURED, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ text: /reading quota/ })).toBeDefined()
  })
}

const HISTORY = {
  days: [0, 40, 120, 80, 200, 160, 100].map((total, i) => ({ date: `2026-10-${13 + i}`, total: total * 1_000_000 })),
}

for (const surface of SURFACES) {
  test(`daily spend shows the 7-day trend on ${surface}`, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    const seeded: Record<string, unknown> = { ...SEEDED, dailyUsage: USAGE, usageHistory: HISTORY }
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in seeded ? { value: { value: seeded[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ key: 'trend' })).toBeDefined()
    expect(await ui.find({ key: 'trend', text: /7 days · average / })).toBeDefined()
    if (surface === 'desktop') {
      const alts = (await ui.findAll({ type: 'Svg' })).map(s => String((s.props as { alt?: string }).alt))
      expect(alts.some(a => a.startsWith('spend, last 7 days'))).toBe(true)
    } else {
      expect(await ui.find({ text: /[▁-█]{7}/ })).toBeDefined()
    }
  })

  test(`daily spend shows no trend row without history on ${surface}`, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    const seeded: Record<string, unknown> = { ...SEEDED, dailyUsage: USAGE }
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in seeded ? { value: { value: seeded[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ key: 'trend' })).toBeUndefined()
  })
}

/** armada's $.store, in memory. */
const memoryStore = (on: Parameters<Extract<Parameters<typeof test>[1], (...a: never[]) => unknown>>[1], mem: Record<string, unknown>) => {
  on('store.get', ($, e) => ({ value: mem[e.key] }))
  on('store.set', ($, e) => { mem[e.key] = e.value; return { value: undefined } })
  on('store.delete', ($, e) => { delete mem[e.key]; return { value: undefined } })
  on('store.keys', () => ({ value: Object.keys(mem) }))
}

test('tool cards start closed; a press opens the detail and the store keeps it', CONFIGURED, async ($, on) => {
  const mem: Record<string, unknown> = {}
  on('clock.now', () => ({ value: NOW }))
  memoryStore(on, mem)
  const { openSections: _, ...seeded } = SEEDED
  on('state.get', { plugin: 'armada' }, ($, e, next) =>
    e.key in seeded ? { value: { value: seeded[e.key], version: 1 } } : next(e),
  )
  const ui = await $.ui.mount({ plugin: 'armada', surface: 'terminal', component: 'Pane', props: paneProps, requestId: 'armada' })
  expect(await ui.find({ key: 'card:kit' })).toBeUndefined()
  await ui.press({ key: 'sec:kit' })
  expect(await ui.find({ key: 'card:kit' })).toBeDefined()
  expect(mem.openSections).toEqual(['kit'])
  await ui.press({ key: 'sec:kit' })
  expect(await ui.find({ key: 'card:kit' })).toBeUndefined()
  expect(mem.openSections).toEqual([])
})

test('the band has no quota row: the hub pill sits right in the shared bar row', async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  on('ui.render', ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
  on('state.get', { plugin: 'armada' }, ($, e, next) =>
    e.key === 'quotas' ? { value: { value: QUOTAS, version: 1 } } : next(e),
  )
  const ui = await $.ui.mount({ plugin: 'armada', surface: 'desktop', component: 'AbovePrompt', props: bandProps })
  expect(await ui.find({ text: /72%/ })).toBeUndefined()
  expect(await ui.find({ key: 'bar-right' })).toBeDefined()
  expect(await ui.find({ key: 'hub' })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'hub-toggle' }))?.props.label).toBe('⌂ hub')
})

test('a new session does not open the hub', async ($, on) => {
  const opened: string[] = []
  on('ui.open', ($, e) => { opened.push(e.id); return { value: { isPlaced: true } } })
  memoryStore(on, {})
  await $.classic.SessionStart({ source: 'startup' }).catch(() => undefined)
  expect(opened).toEqual([])
})

test("skills: a count when closed, this-env-only skills named when open", CONFIGURED, async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  memoryStore(on, {})
  const skills = [
    { name: 'tempo', where: 'user', isKit: true },
    { name: 'my-own', where: 'user', isKit: false },
  ]
  const { openSections: _, ...seeded } = SEEDED
  const live: Record<string, unknown> = { ...seeded, skills }
  on('state.get', { plugin: 'armada' }, ($, e, next) =>
    e.key in live ? { value: { value: live[e.key], version: 1 } } : next(e),
  )
  const ui = await $.ui.mount({ plugin: 'armada', surface: 'desktop', component: 'Pane', props: paneProps, requestId: 'armada' })
  expect(await ui.find({ key: 'sec:skills', text: /2 skill/ })).toBeDefined()
  expect(await ui.find({ text: /my-own/ })).toBeUndefined()
  await ui.press({ key: 'sec:skills' })
  expect(await ui.find({ text: /Only in this environment: my-own/ })).toBeDefined()
  expect(await ui.find({ text: /From the kit: tempo/ })).toBeDefined()
  expect(await ui.find({ text: /install\.ps1 -Pull -Include/ })).toBeDefined()
})

// A dialog or search over the prompt (isPromptCovered): the pane shrinks to its title line, no buttons to steal keys.
test('pane shrinks to its title while the prompt is covered', async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  on('state.get', { plugin: 'armada' }, ($, e, next) =>
    e.key in SEEDED ? { value: { value: SEEDED[e.key], version: 1 } } : next(e),
  )
  const ui = await $.ui.mount({ plugin: 'armada', surface: 'terminal', component: 'Pane', props: { ...paneProps, isPromptCovered: true }, requestId: 'armada' })
  expect(await ui.find({ key: 'header', text: /armada of Claude.*v2026/ })).toBeDefined()
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
})
