// hive: pure decision logic (governor, worker gate, schedule, watchdog, deployment, band).
// No engine calls; hive.tsx uses these and hiveLib.test.ts tests them.
import type { Routine, Status, WatchdogState } from '../types'

export type { Routine, Status, WatchdogState }

const MIN = 60_000
const WEEK_MS = 7 * 24 * 60 * MIN

export const FIVE_HOUR_WAIT = 80
export const WEEK_WAIT = 98
export const BRAKE_MARGIN = 10
export const USER_MS = 20 * MIN
export const SLOW_WORKER_LIMIT = 70
export const FAILURES_TO_ALERT = 2
export const ALERT_QUIET_MS = 60 * MIN

export type QuotaWindow = { pct: number; resetsAt?: number }
/** tempoOff: the tempo switch (<config>/armada/tempo-off) is set, so BRAKE does not apply. */
export type GovernorInput = { now: number; fiveHour?: QuotaWindow; week?: QuotaWindow; lastUserPromptAt?: number; tempoOff?: boolean }
export type GovernorResult = { status: Status; tempo: number | null; reason: string; waitUntil?: number; brake?: boolean }

/** Tempo is at least one day's share (1/7), so the first hours of the week do not trigger a false BRAKE. */
export const TEMPO_FLOOR = 100 / 7

/**
 * Elapsed percentage of the weekly window, TEMPO_FLOOR..100.
 * Four copies, keep them in sync: this one, statusline-pace.ps1, mods/armada/hooks/habits.ts (weeklyTempo), mods/cache-tax/hooks/cacheTaxLib.ts (tempoPct).
 * All four obey the tempo switch (flag file `<config>/armada/tempo-off`): no BRAKE while tempo is off.
 */
export function tempoPct(now: number, weekResetsAt: number): number {
  const left = Math.min(Math.max(weekResetsAt - now, 0), WEEK_MS)
  return Math.max(TEMPO_FLOOR, ((WEEK_MS - left) / WEEK_MS) * 100)
}

export function governor(g: GovernorInput): GovernorResult {
  const { now, fiveHour, week } = g
  const tempo = week?.resetsAt !== undefined ? tempoPct(now, week.resetsAt) : null
  if (fiveHour && fiveHour.pct >= FIVE_HOUR_WAIT) {
    return { status: 'WAIT', tempo, reason: `5-hour quota at ${fiveHour.pct}%`, waitUntil: fiveHour.resetsAt }
  }
  if (week && week.pct >= WEEK_WAIT) {
    return { status: 'WAIT', tempo, reason: `weekly quota at ${week.pct}%`, waitUntil: week.resetsAt }
  }
  if (g.lastUserPromptAt !== undefined && now - g.lastUserPromptAt < USER_MS) {
    return { status: 'USER', tempo, reason: 'the user is in the session' }
  }
  if (!fiveHour || !week || tempo === null) return { status: 'SLOW', tempo, reason: 'no quota reading' }
  if (!g.tempoOff && week.pct > tempo + BRAKE_MARGIN) {
    return { status: 'SLOW', tempo, reason: `weekly ${week.pct}% > tempo ${Math.round(tempo)}% + ${BRAKE_MARGIN} (BRAKE)`, brake: true }
  }
  return { status: 'WORK', tempo, reason: 'quota is on tempo' }
}

export function turnIntervalMs(status: Status): number {
  if (status === 'WORK') return 2 * MIN
  if (status === 'SLOW') return 60 * MIN
  return Infinity
}

/** Why a worker may not be started, or null when it may. */
export function workerDenial(status: Status, fiveHourPct: number | undefined, runningWorkers: number, model?: string, maxWorkers = 1, brake = false): string | null {
  if (model && /opus/i.test(model)) return 'hive: opus workers are not started (Pro plan, workers run on sonnet)'
  if (status === 'WAIT') return 'hive: the governor says WAIT, no workers until the quota resets'
  if (brake) return 'hive: BRAKE (weekly use above tempo + 10), no new workers'
  if (runningWorkers >= maxWorkers) return `hive: workers already running: ${runningWorkers} (at most ${maxWorkers} at a time)`
  if (status === 'SLOW' && (fiveHourPct ?? 0) >= SLOW_WORKER_LIMIT) {
    return `hive: SLOW and the 5-hour quota is at or above ${SLOW_WORKER_LIMIT}%, no new workers`
  }
  return null
}

const pad = (n: number) => String(n).padStart(2, '0')
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** `YYYY-MM-DDTHH:MM` read as local time. */
function localTime(s: string): number {
  // An ISO date-time without an offset is local time (ECMAScript rule).
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? new Date(s).getTime() : NaN
}

/** Routines that are due and not done yet; the key is `routine:<name>:<day>`. */
export function dueRoutines(routines: readonly Routine[], now: number, done: ReadonlySet<string>): { routine: Routine; key: string }[] {
  const out: { routine: Routine; key: string }[] = []
  const today = new Date(now)
  for (const r of routines) {
    if (r.at) {
      const t = localTime(r.at)
      const key = `routine:${r.name}:${r.at.slice(0, 10)}`
      if (t <= now && !done.has(key)) out.push({ routine: r, key })
      continue
    }
    const m = r.daily ? /^(\d{2}):(\d{2})$/.exec(r.daily) : null
    if (!m) continue
    const t = new Date(today.getFullYear(), today.getMonth(), today.getDate(), Number(m[1]), Number(m[2])).getTime()
    const key = `routine:${r.name}:${dayKey(today)}`
    if (t <= now && !done.has(key)) out.push({ routine: r, key })
  }
  return out
}

export const WATCHDOG_EMPTY: WatchdogState = { failures: 0, isFailing: false }

/** Feeds in one check result; returns the event to report, if any. */
export function watchdogStep(prev: WatchdogState, isOk: boolean, now: number): { state: WatchdogState; event: 'failure' | 'recovered' | null } {
  if (isOk) {
    return { state: WATCHDOG_EMPTY, event: prev.isFailing ? 'recovered' : null }
  }
  const failures = prev.failures + 1
  if (failures < FAILURES_TO_ALERT) return { state: { ...prev, failures }, event: null }
  const isQuiet = prev.lastNotifiedAt !== undefined && now - prev.lastNotifiedAt < ALERT_QUIET_MS
  if (isQuiet) return { state: { ...prev, failures, isFailing: true }, event: null }
  return { state: { failures, isFailing: true, lastNotifiedAt: now }, event: 'failure' }
}

function globRegex(glob: string): RegExp {
  const src = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0000/g, '.*')
  return new RegExp(`^${src}$`)
}

/** Tasks of the deployment rows that match the changed files, in order and without duplicates. */
export function deploymentTasks(deployment: readonly { paths: readonly string[]; tasks: readonly string[] }[], changed: readonly string[]): string[] {
  const paths = changed.map(p => p.replace(/\\/g, '/'))
  const out: string[] = []
  for (const d of deployment) {
    const res = d.paths.map(globRegex)
    if (!paths.some(p => res.some(re => re.test(p)))) continue
    for (const task of d.tasks) if (!out.includes(task)) out.push(task)
  }
  return out
}

export type Mode = 'normal' | 'stop' | 'dry'

export function bandText(g: GovernorResult, fiveHourPct: number | undefined, weekPct: number | undefined, activeIssue: string | undefined, workers: number, mode: Mode): string {
  const pct = (n: number | undefined) => (n === undefined ? '?' : `${Math.round(n)}%`)
  const suffix = mode === 'normal' ? '' : ` (${mode})`
  const week = `week ${pct(weekPct)}${g.tempo !== null && weekPct !== undefined ? ` (tempo ${Math.round(g.tempo)}%)` : ''}`
  return [`Hive ${g.status}${suffix}`, `5h ${pct(fiveHourPct)}`, week, ...(activeIssue ? [activeIssue] : []), `workers ${workers}`].join(' · ')
}

/** Context reading logged each turn (percentage and change since the last turn), so the handoff threshold can be tuned from data. */
export function contextEntry(prev: number | undefined, current: number): string {
  const diff = prev === undefined ? '' : ` (${current - prev >= 0 ? '+' : ''}${Math.round(current - prev)})`
  return `context ${Math.round(current)}%${diff}`
}
