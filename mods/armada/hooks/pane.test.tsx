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
  { provider: 'Claude', windows: [{ label: '5 saat', percentUsed: 72, resetsAt: NOW + HOUR }], asOf: NOW, missing: null },
  { provider: 'Antigravity', windows: [], asOf: null, missing: 'yerel kota kaynağı yok' },
]

const ROWS: ProjectRow[] = [
  { id: 'a', name: 'MyTool', branch: 'main', ahead: 1, behind: 0, dirty: 3, lastCommitAt: NOW - 2 * HOUR, lastCommitSubject: 'feat: x', note: { text: 'testler kaldı', at: NOW, kind: 'devir' }, error: null },
  { id: 'b', name: 'Game', branch: '?', ahead: 0, behind: 0, dirty: 0, lastCommitAt: 0, lastCommitSubject: '', note: null, error: 'not a git repo' },
]

const KIT = { version: '2026.10.2', installed: '2026.10.1', drift: 0, review: 0 }
const OPEN_ALL = ['kit', 'quotas', 'usage', 'projects', 'denetim']
const SEEDED: Record<string, unknown> = { projects: ROWS, quotas: QUOTAS, refreshedAt: NOW, kitStatus: KIT, openSections: OPEN_ALL }
const HELP_SEEDED: Record<string, unknown> = { ...SEEDED, openSections: [...OPEN_ALL, 'help'] }
const CONFIGURED = { options: { projects: ['MyTool=C:/dev/MyTool', 'Game=C:/dev/Game'] } }

for (const surface of SURFACES) {
  test(`pane draws loading state on ${surface}`, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key === 'openSections' ? { value: { value: ['projects'], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ text: /ARMADA OF CLAUDE/ })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'refresh' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'sec:help' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'kit-update' })).toBeDefined()
    expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props.label).toBe('↻ Yenile')
    expect((await ui.find({ type: 'Button', key: 'kit-update' }))?.props.label).toBe('⬆ Kiti güncelle')
    expect((await ui.find({ type: 'Button', key: 'help' }))?.props.label).toBe('? Komutlar')
    expect(await ui.find({ text: /plugin configure armada/ })).toBeDefined()
  })

  test(`pane shows the command guide when toggled open on ${surface}`, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in HELP_SEEDED ? { value: { value: HELP_SEEDED[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ text: 'KOMUTLAR' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'cmd:/kontrol' })).toBeDefined()
  })

  test(`pane draws quotas and project cards on ${surface}`, CONFIGURED, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in SEEDED ? { value: { value: SEEDED[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    // Terminal draws the text gauge; desktop draws it as Svg (see the gauge tests below).
    if (surface === 'terminal') expect(await ui.find({ text: /█+░+/ })).toBeDefined()
    expect(await ui.find({ text: /%72/ })).toBeDefined()
    // Each provider with a live source gets its own refresh button; Antigravity has none yet.
    expect(await ui.find({ type: 'Button', key: 'quota:Claude' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'quota:Antigravity' })).toBeUndefined()
    expect(await ui.find({ text: 'MyTool' })).toBeDefined()
    expect(await ui.find({ text: /3 değişik/ })).toBeDefined()
    expect(await ui.find({ text: 'not a git repo' })).toBeDefined()
    // Collapsed by default: one summary row, no note or commit detail.
    expect(await ui.find({ text: /↳ devir/ })).toBeUndefined()
    expect(await ui.find({ text: /son commit/ })).toBeUndefined()
    expect(await ui.find({ text: /v2026.10.1/ })).toBeDefined()
    expect(await ui.find({ text: /2026\.10\.2 hazır, bu makinede 2026\.10\.1 kurulu/ })).toBeDefined()
  })

  test(`quota gauges and status dots follow the surface on ${surface}`, CONFIGURED, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in SEEDED ? { value: { value: SEEDED[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    const svgs = await ui.findAll({ type: 'Svg' })
    const alts = svgs.map(s => String((s.props as { alt?: string }).alt))
    // Desktop: one gauge per quota window + one status dot per project; terminal draws none.
    expect(svgs).toHaveLength(surface === 'desktop' ? 3 : 0)
    if (surface === 'desktop') {
      expect(alts).toContain('Claude 5 saat: %72 kullanıldı')
      expect(alts.filter(a => a.startsWith('durum:'))).toHaveLength(2)
    }
    // The text values stay readable on every surface.
    expect(await ui.find({ text: /%72/ })).toBeDefined()
    expect(await ui.find({ text: /3 değişik/ })).toBeDefined()
    expect(await ui.find({ text: /↑1 ↓0/ })).toBeDefined()
  })

  test(`project row opens and closes its detail on ${surface}`, CONFIGURED, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in SEEDED ? { value: { value: SEEDED[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    await ui.press({ key: 'proj:a' })
    expect(await ui.find({ text: /son commit: feat: x/ })).toBeDefined()
    expect(await ui.find({ text: /testler kaldı/ })).toBeDefined()
    await ui.press({ key: 'proj:a' })
    expect(await ui.find({ text: /testler kaldı/ })).toBeUndefined()
  })

  test(`section titles and header badge draw on ${surface}`, CONFIGURED, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in SEEDED ? { value: { value: SEEDED[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ key: 'title:quotas' })).toBeDefined()
    expect(await ui.find({ key: 'title:projects' })).toBeDefined()
    expect(await ui.find({ text: /2 proje · 1 değişiklikli/ })).toBeDefined()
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
  on('fs.exists', ($, e) => ({ value: /armada[\\/]tempo-kapali$/.test(e.path) ? flag : false }))
  on('fs.write', ($, e) => { writes.push(e.path.replaceAll('\\', '/')); flag = true; return { value: undefined } })
  on('process.run', ($, e) => { runs.push(e.argv); flag = false; return { value: { exitCode: 0, stdout: '', stderr: '' } as never } })
  const ui = await $.ui.mount({ plugin: 'armada', surface: 'desktop', component: 'AbovePrompt', props: bandProps })
  expect((await ui.find({ type: 'Button', key: 'tempo-toggle' }))?.props.label).toBe('tempo açık')
  const label = async () => (await ui.find({ type: 'Button', key: 'tempo-toggle' }))?.props.label
  const settleTo = async (want: string) => {
    for (let i = 0; i < 100 && (await label()) !== want; i += 1) await new Promise(r => setTimeout(r, 10))
  }
  await ui.press({ key: 'tempo-toggle' })
  await settleTo('tempo kapalı')
  expect(writes).toEqual(['C:/cfg/armada/tempo-kapali'])
  expect(await label()).toBe('tempo kapalı')
  await ui.press({ key: 'tempo-toggle' })
  await settleTo('tempo açık')
  expect(runs.some(a => a.join(' ').replaceAll('\\', '/').includes("Remove-Item -LiteralPath 'C:/cfg/armada/tempo-kapali'"))).toBe(true)
  expect((await ui.find({ type: 'Button', key: 'tempo-toggle' }))?.props.label).toBe('tempo açık')
})

test('/hub closes the hub pane when it is up', async ($, on) => {
  const closed: string[] = []
  on('ui.panes', () => ({ value: [{ id: 'armada', title: 'Armada of Claude', isPlaced: true }] as never }))
  on('ui.close', ($, e) => { closed.push(e.id); return { value: undefined } })
  const { text } = await $.command.run({ command: 'hub', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  expect(closed).toEqual(['armada'])
  expect(text).toMatch(/Hub paneli kapandı/)
})

const USAGE = {
  date: '2026-10-19',
  at: NOW,
  providers: [
    { provider: 'Claude', missing: null, sessions: [
      { id: 's1', title: 'Panel işi', project: 'Opt', model: 'claude-opus-5-5', input: 10, cacheWrite: 1_000, cacheRead: 2_000_000, output: 50_000, total: 2_051_010, lastAt: NOW - HOUR },
    ] },
    { provider: 'Codex', missing: null, sessions: [
      { id: 'c1', title: 'testler', project: 'Oyun', model: 'gpt-6-sol', input: 0, cacheWrite: 0, cacheRead: 0, output: 948_990, total: 948_990, lastAt: NOW },
    ] },
    { provider: 'Antigravity', missing: 'yerel kullanım kaydı yok', sessions: [] },
  ],
}

for (const surface of SURFACES) {
  test(`pane shows daily spend, sessions behind ▸ on ${surface}`, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    const seeded: Record<string, unknown> = { ...SEEDED, dailyUsage: USAGE, openUsage: ['Claude'] }
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in seeded ? { value: { value: seeded[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ text: 'GÜNLÜK HARCAMA' })).toBeDefined()
    expect(await ui.find({ text: /bugün 3M token/ })).toBeDefined()
    expect(await ui.find({ text: '2.05M' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'use:Claude' })).toBeDefined()
    // Claude is open: its session line shows; Codex is closed.
    expect(await ui.find({ text: / Panel işi/ })).toBeDefined()
    expect(await ui.find({ text: / testler/ })).toBeUndefined()
    expect(await ui.find({ text: /yerel kullanım kaydı yok/ })).toBeDefined()
  })
}

const DAY = 24 * HOUR
const WEEKLY_QUOTAS: QuotaRow[] = [
  { provider: 'Claude', windows: [{ label: '5 saat', percentUsed: 72, resetsAt: NOW + HOUR }, { label: 'haftalık', percentUsed: 58, resetsAt: NOW + 3.5 * DAY }], asOf: NOW, missing: null },
]

for (const surface of SURFACES) {
  test(`badge strip and tempo marker draw on ${surface}`, CONFIGURED, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    const seeded: Record<string, unknown> = { ...SEEDED, quotas: WEEKLY_QUOTAS }
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key in seeded ? { value: { value: seeded[e.key], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ key: 'badges' })).toBeDefined()
    expect(await ui.find({ text: / DİKKAT / })).toBeDefined()
    if (surface === 'desktop') {
      const alts = (await ui.findAll({ type: 'Svg' })).map(s => String((s.props as { alt?: string }).alt))
      expect(alts).toContain('Claude haftalık: %58 kullanıldı · tempo %50')
    } else {
      expect(await ui.find({ text: /█+│/ })).toBeDefined()
    }
  })

  test(`empty state is a calm line on ${surface}`, CONFIGURED, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    on('state.get', { plugin: 'armada' }, ($, e, next) =>
      e.key === 'openSections' ? { value: { value: ['quotas'], version: 1 } } : next(e),
    )
    const ui = await $.ui.mount({ plugin: 'armada', surface, component: 'Pane', props: paneProps, requestId: 'armada' })
    expect(await ui.find({ key: 'quotas-loading' })).toBeDefined()
    expect(await ui.find({ text: /kotalar okunuyor/ })).toBeDefined()
  })
}

const HISTORY = {
  at: NOW,
  days: [0, 40, 120, 80, 200, 160, 100].map((total, i) => ({ date: `2026-10-${17 + i}`, total: total * 1_000_000 })),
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
    expect(await ui.find({ text: /son 7 gün/ })).toBeDefined()
    if (surface === 'desktop') {
      const alts = (await ui.findAll({ type: 'Svg' })).map(s => String((s.props as { alt?: string }).alt))
      expect(alts.some(a => a.startsWith('son 7 gün harcama'))).toBe(true)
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

test('hub sections start closed with a summary; a title press opens one and the store keeps it', CONFIGURED, async ($, on) => {
  const mem: Record<string, unknown> = {}
  on('clock.now', () => ({ value: NOW }))
  memoryStore(on, mem)
  const { openSections: _, ...seeded } = SEEDED
  on('state.get', { plugin: 'armada' }, ($, e, next) =>
    e.key in seeded ? { value: { value: seeded[e.key], version: 1 } } : next(e),
  )
  const ui = await $.ui.mount({ plugin: 'armada', surface: 'terminal', component: 'Pane', props: paneProps, requestId: 'armada' })
  expect(await ui.find({ text: /2 proje · 1 değişiklikli/ })).toBeDefined()
  expect(await ui.find({ text: 'MyTool' })).toBeUndefined()
  await ui.press({ key: 'sec:projects' })
  expect(await ui.find({ text: 'MyTool' })).toBeDefined()
  expect(mem.openSections).toEqual(['projects'])
  await ui.press({ key: 'sec:projects' })
  expect(await ui.find({ text: 'MyTool' })).toBeUndefined()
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
  expect(await ui.find({ text: /%72/ })).toBeUndefined()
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

test("SKILL'LER section: summary when closed, this-env-only skills tagged when open", CONFIGURED, async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  memoryStore(on, {})
  const skills = [
    { name: 'tempo', where: 'kullanıcı', isKit: true },
    { name: 'my-own', where: 'kullanıcı', isKit: false },
  ]
  const { openSections: _, ...seeded } = SEEDED
  const live: Record<string, unknown> = { ...seeded, skills }
  on('state.get', { plugin: 'armada' }, ($, e, next) =>
    e.key in live ? { value: { value: live[e.key], version: 1 } } : next(e),
  )
  const ui = await $.ui.mount({ plugin: 'armada', surface: 'desktop', component: 'Pane', props: paneProps, requestId: 'armada' })
  expect(await ui.find({ text: '2 skill · 1 yalnız bu env' })).toBeDefined()
  expect(await ui.find({ text: 'my-own' })).toBeUndefined()
  await ui.press({ key: 'sec:skills' })
  expect(await ui.find({ key: 'skill:kullanıcı:my-own' })).toBeDefined()
  expect(await ui.find({ text: 'yalnız bu env' })).toBeDefined()
  expect(await ui.find({ text: /install\.ps1 -Pull -Include/ })).toBeDefined()
})

// A dialog or search over the prompt (isPromptCovered): the pane shrinks to its title line, no buttons to steal keys.
test('pane shrinks to its title while the prompt is covered', async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  on('state.get', { plugin: 'armada' }, ($, e, next) =>
    e.key in SEEDED ? { value: { value: SEEDED[e.key], version: 1 } } : next(e),
  )
  const ui = await $.ui.mount({ plugin: 'armada', surface: 'terminal', component: 'Pane', props: { ...paneProps, isPromptCovered: true }, requestId: 'armada' })
  expect(await ui.find({ text: /ARMADA OF CLAUDE/ })).toBeDefined()
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
})
