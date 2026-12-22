// hive: quota-aware 24/7 development loop. Every minute the governor checks the quota and, when the
// session is idle and allowed to run, sends a routine or a `hive: turn` prompt; every 5 minutes the
// watchdog runs the health checks; the gate limits new workers. Project rules live in
// `.claude/hive.json` (the Rules type below); without it only the governor and the band run.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { HiveView, Routine, WatchdogResult, WatchdogState } from '../types'
import { WATCHDOG_EMPTY, bandText, contextEntry, dueRoutines, governor, turnIntervalMs, watchdogStep, workerDenial } from './hiveLib'
import type { GovernorResult, Mode, QuotaWindow } from './hiveLib'

type Api = EngineInterface
type HealthCheck = { name: string; argv: string[]; timeoutMs?: number }
type Rules = { health: HealthCheck[]; schedule: Routine[]; office?: { urlFile: string }; maxWorkers?: number }

const PANE = 'hive'
const TITLE = 'Armada · Hive'
const MIN = 60_000
const HEARTBEAT_MS = MIN
const WATCHDOG_MS = 5 * MIN
const QUEUE_EMPTY_MS = 30 * MIN
const HANDOFF_CONTEXT_PCT = 60
const PANE_EVENTS = 10
const MAX_EVENTS = 200
const MAX_LOG_LINES = 2000
const TAIL_LINES = 20
const CHECK_TIMEOUT_MS = 30_000
// Reasons $.prompt.submit gives for turning a prompt back (mods/api.md, "Retry a refused or dropped call")
const RETRYABLE = ['the session was stopped and nobody has sent input since', 'was removed from the queue before it ran']
const MODES: readonly Mode[] = ['normal', 'stop', 'dry']
const COMPACT_INSTRUCTIONS = 'Hive handoff: keep the open work (issue, branch, last commit), the hive state and the last decision. docs/HANDOFF.md is up to date.'

const EMPTY_VIEW: HiveView = { status: 'SLOW', reason: 'measuring', band: 'Hive measuring', events: [], upcoming: [], watchdog: [], hasConfig: false }
const view = atom({ plugin: 'hive', key: 'view' } as const, EMPTY_VIEW)
const paneOpen = atom({ plugin: 'hive', key: 'paneOpen' } as const, false)

// Module variables reset on reload; the stop/dry mode and finished routines stay in $.store.
let rules: Rules | null = null
let logPath: string | undefined
let officePath: string | undefined
let lastGovernor: GovernorResult | undefined
let lastFiveHour: number | undefined
let lastUserPromptAt: number | undefined
let isBusy = false
let lastTurnAt = 0
let lastContext: number | undefined
let queueEmptyAt: number | undefined
let isHandoffPending = false
let droppedPrompt: { text: string; at: number } | undefined
let activeIssue: string | undefined
let watchdogStates: Record<string, WatchdogState> = {}
let watchdogResults: WatchdogResult[] = []
const workers = new Set<string>()
const finished = new Set<string>()
const dryLogged = new Set<string>()

async function readMode($: Api): Promise<Mode> {
  const m = await $.store.get('mode')
  return MODES.includes(m as Mode) ? (m as Mode) : 'normal'
}

function quotaWindow(limits: readonly { kind: string; percentUsed: number; resetsAt?: string }[], kind: string): QuotaWindow | undefined {
  const l = limits.find(x => x.kind === kind)
  if (!l) return undefined
  const t = l.resetsAt ? Date.parse(l.resetsAt) : NaN
  return { pct: l.percentUsed, resetsAt: Number.isNaN(t) ? undefined : t }
}

async function logEvent($: Api, text: string): Promise<void> {
  const at = await $.clock.now()
  await update($, view, v => ({ ...v, events: [...v.events, { at, text }].slice(-MAX_EVENTS) }))
  if (!logPath) return
  const line = `${new Date(at).toISOString()} ${text.replace(/\n/g, ' | ')}`
  const old = await $.fs.read(logPath).catch(() => '')
  await $.fs.write(logPath, [...old.split('\n').filter(Boolean), line].slice(-MAX_LOG_LINES).join('\n') + '\n').catch(() => undefined)
}

/** Sends a prompt; in dry or stop mode it only writes to the event log. */
async function send($: Api, text: string, mode: Mode): Promise<void> {
  const first = text.split('\n')[0]
  if (mode !== 'normal') {
    await logEvent($, `${mode}: not sent "${first}"`)
    return
  }
  isBusy = true
  await logEvent($, `prompt: ${first}`)
  void $.prompt.submit({ text })
    .then(r => (r?.drop === undefined ? undefined : promptDropped($, text, r.drop)))
    .catch(err => promptDropped($, text, String(err)))
}

/** After the user presses Esc the engine turns the prompt back with `drop`; no turn starts, so isBusy is released here. */
async function promptDropped($: Api, text: string, reason: string): Promise<void> {
  isBusy = false
  if (RETRYABLE.some(s => reason.includes(s))) droppedPrompt = { text, at: await $.clock.now() }
  await logEvent($, `could not send the prompt: ${reason}`)
}

function routineLabel(r: Routine): string {
  return r.at ? `${r.name} · ${r.at.replace('T', ' ')}` : `${r.name} · daily ${r.daily}`
}

async function writeView($: Api, g: GovernorResult, fiveHour: number | undefined, week: number | undefined, mode: Mode): Promise<void> {
  const keys = new Set(await $.store.keys())
  const upcoming = (rules?.schedule ?? []).filter(r => !(r.at && keys.has(`routine:${r.name}:${r.at.slice(0, 10)}`))).map(routineLabel)
  const band = bandText(g, fiveHour, week, activeIssue, workers.size, mode)
  await update($, view, old => ({ ...old, status: g.status, reason: g.reason, band, upcoming, watchdog: watchdogResults, hasConfig: rules !== null }))
}

async function heartbeat($: Api): Promise<void> {
  const now = await $.clock.now()
  const u = await $.session.usage()
  const fiveHour = quotaWindow(u.rateLimits, 'five_hour')
  const week = quotaWindow(u.rateLimits, 'seven_day')
  const g = governor({ now, fiveHour, week, lastUserPromptAt, tempoOff: await isTempoOff($) })
  const mode = await readMode($)
  lastGovernor = g
  lastFiveHour = fiveHour?.pct
  await writeView($, g, fiveHour?.pct, week?.pct, mode)
  if (!rules || isBusy || mode === 'stop' || g.status === 'WAIT' || g.status === 'USER') return

  // A stopped session takes no prompts until the user types; after that the dropped prompt is sent again instead of being lost.
  if (droppedPrompt) {
    if ((lastUserPromptAt ?? 0) <= droppedPrompt.at) return
    const { text } = droppedPrompt
    droppedPrompt = undefined
    return send($, text, mode)
  }

  if (isHandoffPending) {
    isHandoffPending = false
    if (mode === 'dry') return logEvent($, 'dry: not compacted')
    await logEvent($, 'compact')
    await $.session.compact({ instructions: COMPACT_INSTRUCTIONS }).catch(err => logEvent($, `compact failed: ${String(err)}`))
    return
  }
  if ((u.context.percent ?? 0) >= HANDOFF_CONTEXT_PCT) {
    isHandoffPending = true
    return send($, 'hive: handoff', mode)
  }

  const done = new Set([...(await $.store.keys()), ...dryLogged])
  const [due] = dueRoutines(rules.schedule, now, done)
  if (due) {
    if (mode === 'dry') dryLogged.add(due.key)
    else await $.store.set(due.key, now)
    return send($, due.routine.prompt, mode)
  }
  if (now - lastTurnAt < turnIntervalMs(g.status)) return
  if (queueEmptyAt !== undefined && now - queueEmptyAt < QUEUE_EMPTY_MS) return
  lastTurnAt = now
  const context = u.context.percent ?? 0
  await logEvent($, contextEntry(lastContext, context))
  lastContext = context
  await send($, 'hive: turn', mode)
}

async function runWatchdog($: Api): Promise<void> {
  if (!rules) return
  const root = await $.session.root()
  for (const check of rules.health) {
    let isOk = false
    let output = ''
    try {
      const r = await $.process.run(check.argv, { cwd: root, timeoutMs: check.timeoutMs ?? CHECK_TIMEOUT_MS })
      isOk = r.exitCode === 0
      output = `${r.stdout}\n${r.stderr}`
    } catch (err) {
      output = String(err)
    }
    const now = await $.clock.now()
    const step = watchdogStep(watchdogStates[check.name] ?? WATCHDOG_EMPTY, isOk, now)
    watchdogStates = { ...watchdogStates, [check.name]: step.state }
    const summary = output.split('\n').map(s => s.trim()).filter(Boolean).slice(-1)[0] ?? ''
    watchdogResults = [...watchdogResults.filter(w => w.name !== check.name), { name: check.name, isOk, at: now, summary }]
    if (step.event === 'recovered') {
      await logEvent($, `watchdog: ${check.name} recovered`)
      await $.ui.notify(`${check.name} recovered`, { title: 'Hive watchdog' })
    }
    if (step.event !== 'failure') continue
    await logEvent($, `watchdog: ${check.name} is failing`)
    await $.ui.notify(`${check.name} failed repeatedly`, { title: 'Hive watchdog' })
    const tail = output.split('\n').filter(s => s.trim()).slice(-TAIL_LINES).join('\n')
    if (lastGovernor?.status !== 'USER') await send($, `hive: failure ${check.name}\n${tail}`, await readMode($))
  }
  await update($, view, v => ({ ...v, watchdog: watchdogResults }))
}

function isRules(j: unknown): j is Rules {
  const k = j as Rules
  return !!k && Array.isArray(k.health) && Array.isArray(k.schedule)
    && k.health.every(c => typeof c.name === 'string' && Array.isArray(c.argv) && c.argv.every(a => typeof a === 'string'))
    && k.schedule.every(r => typeof r.name === 'string' && typeof r.prompt === 'string')
}

/** Armada tempo switch: while <config>/armada/tempo-off exists, BRAKE does not apply (same check as armada's io.ts). */
async function isTempoOff($: Api): Promise<boolean> {
  const config = await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)
  const home = config ? undefined : ((await $.env.get('USERPROFILE').catch(() => undefined)) ?? (await $.env.get('HOME').catch(() => undefined)))
  const dir = config || (home ? `${home}/.claude` : '')
  return dir ? $.fs.exists(`${dir}/armada/tempo-off`).catch(() => false) : false
}

async function homeDir($: Api): Promise<string | undefined> {
  const r = await $.process.run(['cmd.exe', '/d', '/c', 'echo %USERPROFILE%']).catch(() => undefined)
  const home = r?.exitCode === 0 ? r.stdout.trim() : ''
  return home && !home.includes('%') ? home.replace(/\\/g, '/') : undefined
}

async function loadRules($: Api): Promise<void> {
  const root = await $.session.root()
  const path = `${root}/.claude/hive.json`
  if (!(await $.fs.exists(path))) return
  try {
    const j: unknown = JSON.parse(await $.fs.read(path))
    if (!isRules(j)) throw new Error('expected health[] and schedule[]')
    rules = j
  } catch (err) {
    await logEvent($, `could not read hive.json: ${String(err)}`)
    return
  }
  const home = await homeDir($)
  const expand = (p: string) => (p.startsWith('~/') ? (home ? `${home}/${p.slice(2)}` : undefined) : p)
  logPath = home ? `${home}/.claude/hive/daily.log` : undefined
  officePath = rules.office ? expand(rules.office.urlFile) : undefined
}

async function openPane($: Api): Promise<void> {
  await update($, paneOpen, () => true)
  await $.ui.open({ id: PANE, title: TITLE })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'hive', description: 'Hive panel; stop, resume, dry' })
    await loadRules($)
    const onError = (err: unknown) => logEvent($, `hive error: ${String(err)}`)
    $.clock.every(HEARTBEAT_MS, () => void heartbeat($).catch(onError))
    if (rules) $.clock.every(WATCHDOG_MS, () => void runWatchdog($).catch(onError))
    void heartbeat($).catch(onError)
    return next(e)
  })

  on('command.run', { command: 'hive' }, async ($, e) => {
    const arg = e.args.trim()
    if (arg === 'stop' || arg === 'dry') {
      await $.store.set('mode', arg)
      await logEvent($, `mode: ${arg}`)
      return { text: arg === 'stop' ? 'Hive stopped: it sends no prompts.' : 'Hive is in dry mode: it writes to the event log instead of sending prompts.' }
    }
    if (arg === 'resume') {
      await $.store.set('mode', 'normal')
      await logEvent($, 'mode: normal')
      return { text: 'Hive resumed.' }
    }
    if (await read($, paneOpen)) {
      await $.ui.close({ id: PANE })
      await update($, paneOpen, () => false)
      return { text: 'Hive panel closed.' }
    }
    await openPane($)
    return { text: 'Hive panel opened.' }
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) await update($, paneOpen, () => false)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.origin.kind === 'composer' || e.origin.kind === 'bridge') lastUserPromptAt = await $.clock.now()
    return next(e)
  })

  on('turn.start', ($, e, next) => {
    if (!e.agentId) isBusy = true
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) {
      workers.delete(e.agentId)
      finished.add(e.agentId)
      return next(e)
    }
    isBusy = false
    if (/queue (is )?empty/i.test(e.answer)) queueEmptyAt = await $.clock.now()
    activeIssue = /#\d+/.exec(e.answer)?.[0] ?? activeIssue
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    if (!rules) return next(e)
    const denial = workerDenial(lastGovernor?.status ?? 'SLOW', lastFiveHour, workers.size, e.model, rules.maxWorkers, lastGovernor?.brake)
    if (denial) {
      await logEvent($, denial)
      return { deny: denial }
    }
    const r = await next(e)
    if (r.agentId && !finished.has(r.agentId)) workers.add(r.agentId)
    return r
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { Text } = $.ui.resolve(e)
    const v = await read($, view)
    return <Text dimColor>{v.band}</Text>
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Link, Text } = $.ui.resolve(e)
    const v = await read($, view)
    const clock = (at: number) => new Date(at).toTimeString().slice(0, 5)
    const office = officePath ? (await $.fs.read(officePath).catch(() => '')).trim() : ''
    return (
      <Box flexDirection="column">
        <Text bold>{v.band}</Text>
        <Text dimColor>{v.reason}{v.hasConfig ? '' : ' · no hive.json, governor only'}</Text>
        {office && <Link href={office} label="Office" />}
        <Text bold>Recent events</Text>
        {v.events.length === 0 && <Text dimColor>No events yet.</Text>}
        {v.events.slice(-PANE_EVENTS).map(o => <Text>{clock(o.at)} {o.text}</Text>)}
        <Text bold>Upcoming routines</Text>
        {v.upcoming.length === 0 && <Text dimColor>No routines.</Text>}
        {v.upcoming.map(s => <Text>{s}</Text>)}
        <Text bold>Watchdog</Text>
        {v.watchdog.length === 0 && <Text dimColor>No checks yet.</Text>}
        {v.watchdog.map(w => <Text color={w.isOk ? 'green' : 'red'}>{w.isOk ? 'ok' : 'failed'} {w.name} {clock(w.at)} {w.summary}</Text>)}
      </Box>
    )
  })
}
