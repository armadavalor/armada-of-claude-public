import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { DailyUsage, DaySpend, FirstStep, Note, ProjectRow, QuotaRow, UsageHistory } from '../types'
import { header, layoutOf, projectsCard, quotaCards, spendCard, suggestionCard, toolCards, toolRow } from './cards'
import { type Alerts, alertState, alertToasts, claudeTempo } from './viz'
import { isYoung, readCache, refreshCached } from './cache'
import type { Source } from './cache'
import { withBar } from './bar'
import { FIRST_STEPS_FOOTER, FIRST_STEPS_TITLE, firstSteps, hideKey } from './firstSteps'
import {
  HABIT_PREFIX, RETENTION_MS, dayKey, newHabit, parseHabit, pickSuggestion,
  sessionMetricsLine, snoozeFor, suggestionsText, weeklyTempo, withCommand, withTurn,
} from './habits'
import type { SessionHabit, Snoozes, Suggestion } from './habits'
import type { CommandEntry } from './help'
import { helpItems, helpText, parseCheckArgs, parseDirection } from './help'
import {
  CLI_PROVIDER,
  autoNoteText,
  claudeQuota,
  clip,
  addToLayer,
  dailyTotal,
  effectiveProjects,
  fmtTokens,
  liveLimits,
  liveRow,
  parseAgyUsage,
  parseCliUsage,
  parseCodexAppServer,
  parseCodexLine,
  parseDailySeries,
  parseDailyUsage,
  parseGitStatus,
  optionList,
  kitSyncToast,
  NO_PARTS,
  parseKitCheck,
  parseLastCommit,
  parseProjectInput,
  parseProjects,
  projectForCwd,
  quotaTitle,
  relTime,
  removeFromLayer,
  untilTime,
  withToday,
  classifySkills,
  kitSkillNames,
} from './lib'
import type { ClaudeLimit, KitStatus, Project, ProjectLayer, SkillRow } from './lib'
import {
  AUTO_FILE,
  HANDOFF_SYSTEM,
  DOCS,
  GITHUB_SLUG,
  ISSUE_LIMIT,
  appendAutoBlock,
  buildMemoryContext,
  handoffPrompt,
  hasAutoBlock,
  isEmptyHandoff,
  parseHandoffMeta,
  parseIssues,
  redact,
  renderAutoBlock,
  renderHandoffDoc,
  stripAutoBlock,
  substantiveMessages,
  withAutoBlock,
} from './memory'
import type { GitFacts } from './memory'

import { configDir, fileExists, isTempoOff, joinPath, readText, run, runMemory, tempoFlagPath } from './io'
import type { Api, RunResult } from './io'
import { auditText, loadAuditView, reportPath, runAudit } from './auditIo'
import type { AuditView } from './auditIo'

const PANE = 'armada'
const TITLE = 'Armada of Claude'
/** Pane width until the surface has measured. */
const DEFAULT_COLUMNS = 80
const NO_PROJECTS = 'no projects: “+ Add project” on the Projects card (or claude plugin configure armada@inline)'
const HUB_CLOSED = 'Hub panel closed; /hub opens it again.'
const REFRESH_MS = 5 * 60_000
/** How long a shared value counts as new. Just under REFRESH_MS, so an open hub reads again on every tick. */
const PROJECTS_FRESH_MS = 4 * 60_000
const CODEX_FRESH_MS = 4 * 60_000
/** Starts the Antigravity CLI for some seconds, for a limit that moves by the week. */
const AGY_FRESH_MS = 15 * 60_000
const AGY_TIMEOUT_MS = 20_000
/** Starts the Claude CLI twice, about 7 s together. */
const CLI_FRESH_MS = 15 * 60_000
const CLI_TIMEOUT_MS = 45_000
/** Reads every transcript touched today (seconds of disk work): not on every tick. */
const USAGE_FRESH_MS = 10 * 60_000
const KIT_FRESH_MS = 30 * 60_000
const TAIL_BYTES = 3_000_000
const HANDOFF_MESSAGES = 30
const RECENT_PROMPTS = 5
const NOTE_CHARS = 400
const HANDOFF_FRESH_MS = 30 * 60_000
const GIT_TIMEOUT_MS = 10_000
const GH_TIMEOUT_MS = 5_000
const LOG_LINES = 5
const MESSAGE_CHARS = 600
const KIT_TIMEOUT_MS = 60_000
const SECTIONS_STORE_KEY = 'openSections'
const SETUP_HIDDEN_KEY = 'firstStepsHidden'
const PROJECTS_ADDED_KEY = 'projectsAdded'
const PROJECTS_HIDDEN_KEY = 'projectsHidden'
const CLAUDE_LIMITS_KEY = 'claudeLimits'
const USAGE_TIMEOUT_MS = 60_000
const USAGE_SCRIPT = 'scripts/daily-usage.mjs'
const TREND_DAYS = 14
/** The 14-day scan reads every transcript (up to two minutes on a busy machine): once a day, by one session. */
const TREND_TIMEOUT_MS = 240_000

const kitStatus = atom({ plugin: 'armada', key: 'kitStatus' } as const, null as KitStatus | null)
const skills = atom({ plugin: 'armada', key: 'skills' } as const, null as SkillRow[] | null)
const auditView = atom({ plugin: 'armada', key: 'audit' } as const, null as AuditView | null)
const projects = atom({ plugin: 'armada', key: 'projects' } as const, [])
const quotas = atom({ plugin: 'armada', key: 'quotas' } as const, [])
const alerts = atom({ plugin: 'armada', key: 'alerts' } as const, { brake: false, five: false } as Alerts)
const refreshedAt = atom({ plugin: 'armada', key: 'refreshedAt' } as const, 0)
const isRefreshing = atom({ plugin: 'armada', key: 'isRefreshing' } as const, false)
const auditMetrics = atom({ plugin: 'armada', key: 'auditMetrics' } as const, null as string | null)
/** Hub sections shown open; all start closed and the choice is kept across sessions. */
const openSections = atom({ plugin: 'armada', key: 'openSections' } as const, [] as string[])
const openProjects = atom({ plugin: 'armada', key: 'openProjects' } as const, [] as string[])
/** Whether the hub pane is up; drives the ⌂ Hub toggle on the hint line under the prompt. */
const hubOpen = atom({ plugin: 'armada', key: 'hubOpen' } as const, false)
/** Mirrors the tempo switch file (io.ts TEMPO_FLAG); read at start, on each refresh and after a toggle. */
const tempoOff = atom({ plugin: 'armada', key: 'tempoOff' } as const, false)
const dailyUsage = atom({ plugin: 'armada', key: 'dailyUsage' } as const, null as DailyUsage | null)
const usageHistory = atom({ plugin: 'armada', key: 'usageHistory' } as const, null as UsageHistory | null)
const openUsage = atom({ plugin: 'armada', key: 'openUsage' } as const, [] as string[])
const suggestion = atom({ plugin: 'armada', key: 'suggestion' } as const, null as Suggestion | null)
/** How many projects the effective list has (rows load later); set whenever the list is read. */
const projectTotal = atom({ plugin: 'armada', key: 'projectTotal' } as const, 0)
const projectAddOpen = atom({ plugin: 'armada', key: 'projectAddOpen' } as const, false)
/** One line shown in the Projects section when the last add/remove was refused. */
const projectError = atom({ plugin: 'armada', key: 'projectError' } as const, '')
const setupSteps = atom({ plugin: 'armada', key: 'setupSteps' } as const, null as FirstStep[] | null)

type CachedLimits = { limits: ClaudeLimit[]; at: number }

const noteKey = (id: string) => `note:${id}`

const CODEX_TAIL_PS = (path: string) =>
  [
    `$p='${path.replace(/'/g, "''")}'`,
    `$fs=[IO.File]::Open($p,'Open','Read','ReadWrite')`,
    `$n=[Math]::Min($fs.Length,${TAIL_BYTES});[void]$fs.Seek(-$n,'End')`,
    `$b=New-Object byte[] $n;[void]$fs.Read($b,0,$n);$fs.Close()`,
    `$t=[Text.Encoding]::UTF8.GetString($b);$i=$t.LastIndexOf('"rate_limits"');if($i -lt 0){exit 0}`,
    `$s=$t.LastIndexOf([char]10,$i)+1;$e=$t.IndexOf([char]10,$i);if($e -lt 0){$e=$t.Length}`,
    `[Console]::Out.Write($t.Substring($s,$e-$s))`,
  ].join(';')

const CODEX_LIVE_TIMEOUT_S = 12
const CODEX_RPC = [
  '{"jsonrpc":"2.0","method":"initialize","id":1,"params":{"clientInfo":{"name":"armada","title":null,"version":"1"},"capabilities":null}}',
  '{"jsonrpc":"2.0","method":"initialized"}',
  '{"jsonrpc":"2.0","method":"account/rateLimits/read","id":2}',
]
// `codex app-server` quits when stdin closes, so $.process.run's stdin cannot drive it:
// this keeps stdin open, prints the id-2 answer line and kills the server. Token-free.
const CODEX_LIVE_PS = [
  `$c=Join-Path $env:APPDATA 'npm\\node_modules\\@openai\\codex\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe'`,
  `if(-not(Test-Path $c)){$g=Get-Command codex.exe -ErrorAction SilentlyContinue;if(-not $g){exit 0};$c=$g.Source}`,
  `$i=New-Object Diagnostics.ProcessStartInfo $c,'app-server'`,
  `$i.UseShellExecute=$false;$i.RedirectStandardInput=$true;$i.RedirectStandardOutput=$true;$i.CreateNoWindow=$true`,
  `$i.StandardOutputEncoding=[Text.Encoding]::UTF8;$p=[Diagnostics.Process]::Start($i)`,
  ...CODEX_RPC.map(line => `$p.StandardInput.WriteLine('${line}')`),
  `$p.StandardInput.Flush();$d=(Get-Date).AddSeconds(${CODEX_LIVE_TIMEOUT_S})`,
  `try{while((Get-Date) -lt $d){$r=$p.StandardOutput.ReadLineAsync();if(-not $r.Wait([Math]::Max(1,[int]($d-(Get-Date)).TotalMilliseconds))){break};$l=$r.Result;if($null -eq $l){break};if($l -match '^\\{[^{]*"id":2,'){[Console]::Out.Write($l);break}}}finally{try{$p.Kill()}catch{}}`,
].join(';')

/**
 * The terminal `claude` login's usage: no tokens, no transcript. The CLAUDE and ANTHROPIC variables go first, or the CLI reads this
 * session's account (CONFIG_DIR stays: the login lives there); no setting sources, or it loads every mod and MCP server (42 s, not 6). `{}` = no CLI, signed out or same account.
 */
const CLI_USAGE_PS = [
  `$ErrorActionPreference='SilentlyContinue';$own=$env:CLAUDE_CODE_ORGANIZATION_UUID`,
  `Get-ChildItem Env:|Where-Object{$_.Name -match '^(CLAUDE(?!_CONFIG_DIR$)|ANTHROPIC)'}|ForEach-Object{Remove-Item "Env:$($_.Name)"}`,
  `Set-Location ([IO.Path]::GetTempPath())`,
  `$a=if(Get-Command claude){claude auth status|ConvertFrom-Json}`,
  `if(-not $a.loggedIn -or -not $a.orgId -or $a.orgId -eq $own){'{}';exit 0}`,
  `$u=claude -p /usage --output-format json --no-session-persistence --setting-sources=`,
  `if($LASTEXITCODE -ne 0){exit 1}`,
  `$d=if($env:CLAUDE_CONFIG_DIR){$env:CLAUDE_CONFIG_DIR}else{$HOME}`,
  `$m=[regex]::Match([IO.File]::ReadAllText((Join-Path $d '.claude.json')),'"cachedUsageUtilization"\\s*:\\s*\\{\\s*"fetchedAtMs"\\s*:\\s*(\\d+)')`,
  `$at=if($m.Success){[long]$m.Groups[1].Value}`,
  `@{plan=$a.subscriptionType;at=$at;usage=[string]($u|ConvertFrom-Json).result}|ConvertTo-Json -Compress`,
  `exit 0`,
].join(';')

async function git($: Api, root: string, args: string[]) {
  const res = await $.process.run(['git', '-C', root, ...args], { timeoutMs: 10_000 })
  if (res.exitCode !== 0) throw new Error(clip(res.stderr || `git ${args[0]} exit ${res.exitCode}`, 80))
  return res.stdout
}

async function loadNote($: Api, id: string): Promise<Note | null> {
  return ((await $.store.get(noteKey(id))) as Note | undefined) ?? null
}

async function loadProject($: Api, p: Project): Promise<ProjectRow> {
  const note = await loadNote($, p.id)
  const base = { id: p.id, name: p.name, note }
  try {
    const [status, log] = await Promise.all([
      git($, p.root, ['status', '--porcelain=v1', '-b']),
      git($, p.root, ['log', '-1', '--format=%ct%x1f%s']),
    ])
    const s = parseGitStatus(status)
    const c = parseLastCommit(log)
    return { ...base, ...s, lastCommitAt: c.at, lastCommitSubject: c.subject, error: null }
  } catch (err) {
    return {
      ...base,
      branch: '?',
      ahead: 0,
      behind: 0,
      dirty: 0,
      lastCommitAt: 0,
      lastCommitSubject: '',
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

async function newestDir($: Api, path: string) {
  const entries = await $.fs.list(path)
  const dirs = entries.filter(e => e.kind === 'dir').map(e => e.name).sort()
  return dirs.length ? `${path}/${dirs[dirs.length - 1]}` : null
}

// CODEX_HOME is Codex's own override; otherwise ~/.codex.
async function codexSessionsDir($: Api): Promise<string | null> {
  const codexHome = await $.env.get('CODEX_HOME')
  if (codexHome) return joinPath(codexHome, 'sessions')
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  return home ? joinPath(home, '.codex/sessions') : null
}

/** Windows PowerShell 5.1 is always there on Windows; elsewhere (macOS) only pwsh is. */
const psExe = async ($: Api) => ((await $.env.get('OS')) === 'Windows_NT' ? 'powershell' : 'pwsh')

const powershell = async ($: Api, script: string) =>
  $.process.run([await psExe($), '-NoProfile', '-NonInteractive', '-Command', script], { timeoutMs: 15_000 })

/** Live limits from `codex app-server`; null when Codex is missing, signed out or slow. */
async function codexLiveQuota($: Api): Promise<QuotaRow | null> {
  try {
    const res = await powershell($, CODEX_LIVE_PS)
    return parseCodexAppServer(res.stdout, await $.clock.now())
  } catch {
    return null
  }
}

/** Live first; otherwise the newest Codex CLI session file (its age shows on the row). */
async function codexQuota($: Api): Promise<QuotaRow> {
  return (await codexLiveQuota($)) ?? codexRolloutQuota($)
}

async function codexRolloutQuota($: Api): Promise<QuotaRow> {
  const missing = (why: string): QuotaRow => ({ provider: 'Codex', windows: [], asOf: null, missing: why })
  try {
    let dir: string | null = await codexSessionsDir($)
    for (let depth = 0; depth < 3 && dir; depth += 1) dir = await newestDir($, dir)
    if (!dir) return missing('no session file')
    const files = (await $.fs.list(dir))
      .filter(e => e.kind === 'file' && e.name.startsWith('rollout-') && e.name.endsWith('.jsonl'))
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
    if (!files[0]) return missing('no session file')
    const res = await powershell($, CODEX_TAIL_PS(`${dir}/${files[0].name}`))
    return parseCodexLine(res.stdout.trim()) ?? missing('no quota line in the last session')
  } catch (err) {
    return missing(clip(err instanceof Error ? err.message : String(err), 60))
  }
}

/** Today's tokens per session from scripts/daily-usage.mjs (node); null keeps the last result. */
async function loadDailyUsage($: Api, now: number): Promise<DailyUsage | null> {
  const root = $.plugin.root.replace(/[\\/]\.claude-plugin[\\/]?$/, '')
  try {
    const res = await $.process.run(['node', joinPath(root, USAGE_SCRIPT)], { timeoutMs: USAGE_TIMEOUT_MS })
    const parsed = res.exitCode === 0 ? parseDailyUsage(res.stdout) : null
    return parsed ? { ...parsed, at: now } : null
  } catch {
    return null
  }
}

/** Per-day totals for the sparkline; null when node or the scan failed. */
async function loadTrend($: Api): Promise<DaySpend[] | null> {
  const root = $.plugin.root.replace(/[\\/]\.claude-plugin[\\/]?$/, '')
  const res = await run($, ['node', joinPath(root, USAGE_SCRIPT), '--days', String(TREND_DAYS)], TREND_TIMEOUT_MS)
  return res.ok ? parseDailySeries(res.out) : null
}

async function loadLayer($: Api): Promise<ProjectLayer> {
  const strings = async (key: string) => {
    const v = await $.store.get(key)
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  }
  return { added: await strings(PROJECTS_ADDED_KEY), hidden: await strings(PROJECTS_HIDDEN_KEY) }
}

/** The effective list, re-read at each use: the panel adds and removes projects while the session runs. */
async function activeList($: Api, optionEntries: readonly string[]): Promise<readonly Project[]> {
  return effectiveProjects(optionEntries, await loadLayer($))
}

async function saveLayer($: Api, layer: ProjectLayer): Promise<void> {
  await $.store.set(PROJECTS_ADDED_KEY, [...layer.added])
  await $.store.set(PROJECTS_HIDDEN_KEY, [...layer.hidden])
}

/** "+ Add project" submit: validates, stores in the panel layer, refreshes the card. The refusal is one line in the card. */
async function addProject($: Api, optionEntries: readonly string[], text: string): Promise<void> {
  const parsed = parseProjectInput(text)
  if ('error' in parsed) return void (await update($, projectError, () => parsed.error))
  const { project } = parsed
  const layer = await loadLayer($)
  const current = effectiveProjects(optionEntries, layer)
  if (current.some(p => p.id === project.id)) {
    return void (await update($, projectError, () => `“${project.name}” is already listed`))
  }
  // A hidden option project comes back with its own path (shortcut: the typed path is ignored then).
  const isHiddenOption = layer.hidden.includes(project.id) && parseProjects(optionEntries).some(o => o.id === project.id)
  if (!isHiddenOption && !(await fileExists($, project.root))) {
    return void (await update($, projectError, () => `Path not found: ${project.root}`))
  }
  await saveLayer($, addToLayer(layer, optionEntries, project))
  await update($, projectError, () => '')
  await update($, projectAddOpen, () => false)
  // Forced: a read already under way still has the old list.
  await refreshProjects($, optionEntries, true)
}

/** "remove": asks first, then drops/hides the project from the panel only; nothing on disk or in settings changes. */
async function removeProject($: Api, optionEntries: readonly string[], id: string, name: string): Promise<void> {
  const answer = await $.ui.ask(`Remove “${name}” from the panel? Nothing is deleted from disk or settings.`, ['Remove', 'Cancel'])
  if (answer !== 'Remove') return
  await saveLayer($, removeFromLayer(await loadLayer($), optionEntries, id))
  await update($, projectError, () => '')
  const left = (await read($, projects)).filter(r => r.id !== id)
  await update($, projects, () => left)
  await update($, projectTotal, () => left.length)
}

async function closeAdd($: Api): Promise<void> {
  await update($, projectAddOpen, () => false)
  await update($, projectError, () => '')
}

const QUOTA_ORDER = ['Claude', CLI_PROVIDER, 'Codex', 'Antigravity']

async function putQuota($: Api, row: QuotaRow): Promise<void> {
  await update($, quotas, rows => [...rows.filter(r => r.provider !== row.provider), row]
    .sort((a, b) => QUOTA_ORDER.indexOf(a.provider) - QUOTA_ORDER.indexOf(b.provider)))
}

/** The Claude numbers this session last saw; null until the first look after a (re)load. */
let seenLimits: string | null = null

/**
 * Claude quota + threshold toasts: no process, cheap enough for every session's timer. `isAnswered` = an answer
 * just came, so this session's numbers are the newest. Otherwise an idle session keeps repeating its last
 * answer's numbers, and what any session stored since then wins.
 */
async function refreshClaude($: Api, isAnswered = false): Promise<void> {
  const limits: readonly ClaudeLimit[] = (await $.session.usage().catch(() => null))?.rateLimits ?? []
  const now = await $.clock.now()
  const text = JSON.stringify(limits)
  const isNews = isAnswered || (seenLimits !== null && text !== seenLimits)
  seenLimits = text
  await putQuota($, await claudeRow($, limits, now, isNews))
  await notifyThresholds($)
}

const codexSource = ($: Api): Source<QuotaRow> => ({
  key: 'codex',
  isFresh: (e, now) => isYoung(e.at, now, CODEX_FRESH_MS),
  load: () => codexQuota($),
  show: row => putQuota($, row),
})

async function refreshCodex($: Api, isForced = false): Promise<number> {
  return refreshCached($, codexSource($), isForced)
}

/** `agy usage` spends no tokens. Null, so no card, where the CLI is not installed or signed out. */
const agySource = ($: Api): Source<QuotaRow> => ({
  key: 'agy',
  isFresh: (e, now) => isYoung(e.at, now, AGY_FRESH_MS),
  load: async () => {
    const res = await run($, ['agy', 'usage', '--json'], AGY_TIMEOUT_MS)
    return res.ok ? parseAgyUsage(res.out, await $.clock.now()) : null
  },
  show: row => putQuota($, row),
})

/** Only the desktop app names its sessions' account; a terminal session is on the CLI's own, so it has no second one. */
async function refreshCli($: Api, isForced = false): Promise<number> {
  const org = await $.env.get('CLAUDE_CODE_ORGANIZATION_UUID')
  if (!org) return 0
  return refreshCached<{ row: QuotaRow | null }>($, {
    // Per account: what is a second account here is the own one in a session signed in to it.
    key: `claude-cli:${org}`,
    isFresh: (e, now) => isYoung(e.at, now, CLI_FRESH_MS),
    load: async () => {
      const res = await run($, [await psExe($), '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', CLI_USAGE_PS], CLI_TIMEOUT_MS)
      return res.ok ? parseCliUsage(res.out, await $.clock.now()) : null
    },
    show: async ({ row }) => {
      if (row) await putQuota($, liveRow(row, await $.clock.now()))
      else await update($, quotas, rows => rows.filter(r => r.provider !== CLI_PROVIDER))
    },
  }, isForced)
}

type ProjectsRead = { readonly signature: string; readonly rows: ProjectRow[] }

/** Notes live in the store and the list may have changed meanwhile: both are read again before cached rows are drawn. */
async function showProjects($: Api, optionEntries: readonly string[], rows: readonly ProjectRow[]): Promise<void> {
  const ids = new Set((await activeList($, optionEntries)).map(p => p.id))
  const live = await Promise.all(rows.filter(r => ids.has(r.id)).map(async r => ({ ...r, note: await loadNote($, r.id) })))
  await update($, projects, () => live)
}

async function refreshProjects($: Api, optionEntries: readonly string[], isForced = false): Promise<number> {
  const list = await activeList($, optionEntries)
  const signature = list.map(p => `${p.id}=${p.root}`).join('|')
  await update($, projectTotal, () => list.length)
  return refreshCached<ProjectsRead>($, {
    key: 'projects',
    canShow: v => v.signature === signature,
    isFresh: (e, now) => isYoung(e.at, now, PROJECTS_FRESH_MS),
    load: async () => ({ signature, rows: await Promise.all(list.map(p => loadProject($, p))) }),
    show: v => showProjects($, optionEntries, v.rows),
  }, isForced)
}

async function refreshUsage($: Api, isForced = false): Promise<number> {
  const now = await $.clock.now()
  const today = dayKey(now)
  // Left from yesterday: "today" must not show it.
  await update($, dailyUsage, u => (u && u.date !== today ? null : u))
  return refreshCached<DailyUsage>($, {
    key: 'usage',
    canShow: v => v.date === today,
    isFresh: (e, at) => isYoung(e.at, at, USAGE_FRESH_MS),
    load: () => loadDailyUsage($, now),
    show: v => update($, dailyUsage, () => v).then(() => undefined),
  }, isForced)
}

/** Fresh once its last day is today; today's own bar comes from the daily spend (lib withToday). */
async function refreshTrend($: Api): Promise<number> {
  return refreshCached<DaySpend[]>($, {
    key: 'trend',
    leaseMs: TREND_TIMEOUT_MS,
    isFresh: (e, now) => e.value[e.value.length - 1]?.date === dayKey(now),
    load: () => loadTrend($),
    show: async days => { await update($, usageHistory, () => ({ days })) },
  })
}

/** Hub open, tick while open, or ↻ (`isForced`): each source draws its last shared value at once and its new one when it lands. */
async function refreshHub($: Api, optionEntries: readonly string[], isForced = false): Promise<void> {
  await update($, isRefreshing, () => true)
  // Up to two minutes once a day: nothing waits for it.
  void refreshTrend($).catch(() => undefined)
  const [usageAt, projectsAt] = await Promise.allSettled([
    refreshUsage($, isForced), refreshProjects($, optionEntries, isForced),
    refreshClaude($), refreshCodex($, isForced), refreshCached($, agySource($), isForced), refreshCli($, isForced), refreshKit($, isForced), refreshAuditMetrics($),
  ])
  const ats = [usageAt, projectsAt].map(r => (r.status === 'fulfilled' ? r.value : 0)).filter(at => at > 0)
  const now = await $.clock.now()
  await update($, refreshedAt, () => (ats.length ? Math.min(...ats) : now))
  await update($, isRefreshing, () => false)
}

async function isHubUp($: Api): Promise<boolean> {
  return $.ui.panes().then(ps => ps.some(p => p.id === PANE && p.isPlaced), () => false)
}

/** Every session's timer. Hub closed: tempo flag and Claude thresholds only, no process. */
async function tick($: Api, optionEntries: readonly string[]): Promise<void> {
  await syncTempo($)
  if (await isHubUp($)) await refreshHub($, optionEntries)
  else await refreshClaude($)
}

/** Toasts each threshold once per crossing: the last seen state lives in an atom, so a refresh above it stays quiet. */
async function notifyThresholds($: Api) {
  const cur = alertState(await read($, quotas), await $.clock.now(), await read($, tempoOff))
  const prev = await read($, alerts)
  await update($, alerts, () => cur)
  for (const text of alertToasts(prev, cur)) $.ui.toast(text)
}

/** Live limits are cached; a new session shows the last ones (with their age) until its first answer. */
async function claudeRow($: Api, limits: readonly ClaudeLimit[], now: number, isNews: boolean): Promise<QuotaRow> {
  // Per account: a terminal session on another account must not feed this one's card and tempo.
  const org = await $.env.get('CLAUDE_CODE_ORGANIZATION_UUID')
  const key = org ? `${CLAUDE_LIMITS_KEY}:${org}` : CLAUDE_LIMITS_KEY
  const cached = (await $.store.get(key)) as CachedLimits | undefined
  if (limits.length > 0 && (isNews || !cached)) {
    await $.store.set(key, { limits: [...limits], at: now })
    return claudeQuota(limits, now)
  }
  const live = cached ? liveLimits(cached.limits, now) : []
  return cached && live.length > 0 ? claudeQuota(live, now, cached.at) : claudeQuota([], now)
}

/** Seats the pane, then fills it: the last shared values show at once. */
async function openPane($: Api, optionEntries: readonly string[]) {
  const opened = await $.ui.open({ id: PANE, title: TITLE })
  // Unasked opens may wait undrawn (isPlaced false): the toggle must not read that as "up".
  await update($, hubOpen, () => opened.isPlaced)
  void refreshHub($, optionEntries).catch(() => undefined)
  return opened
}

/** Close only a pane that is actually drawn; an open-but-undrawn one is opened again (asked = placed). */
async function toggleHub($: Api, optionEntries: readonly string[]): Promise<void> {
  const pane = (await $.ui.panes()).find(p => p.id === PANE)
  if (pane?.isPlaced) await $.ui.close({ id: PANE })
  else await openPane($, optionEntries)
}

async function syncTempo($: Api): Promise<void> {
  const off = await isTempoOff($)
  await update($, tempoOff, () => off)
}

/** Flips the tempo switch file; returns the new state (true = off). $.fs has no delete, so removal goes through PowerShell. */
async function toggleTempo($: Api): Promise<boolean> {
  const path = await tempoFlagPath($)
  if (!path) return false
  if (await isTempoOff($)) await powershell($, `Remove-Item -LiteralPath '${path.replace(/'/g, "''")}' -Force -ErrorAction SilentlyContinue`).catch(() => null)
  else await $.fs.write(path, '').catch(() => undefined)
  const off = await isTempoOff($)
  await update($, tempoOff, () => off)
  await notifyThresholds($)
  return off
}

// --- Habits -> suggestions (rules in habits.ts). One store record per session, so parallel sessions never race.
const SUGGESTION_DAY_KEY = 'brief:seen'
const SNOOZE_KEY = 'snooze'
const habitKey = (id: string) => `${HABIT_PREFIX}s:${id}`

async function trackHabit($: Api, fn: (h: SessionHabit) => SessionHabit): Promise<void> {
  try {
    const id = await $.session.id()
    const h = parseHabit(await $.store.get(habitKey(id))) ?? newHabit(id, await $.clock.now())
    await $.store.set(habitKey(id), fn(h))
  } catch {
    // counting must never disturb the session
  }
}

async function loadHabits($: Api, now: number): Promise<SessionHabit[]> {
  const keys = (await $.store.keys()).filter(k => k.startsWith(HABIT_PREFIX))
  const all = await Promise.all(keys.map(async key => ({ key, h: parseHabit(await $.store.get(key)) })))
  const isLive = (h: SessionHabit | null): h is SessionHabit => h !== null && h.startedAt > now - RETENTION_MS
  await Promise.all(all.filter(x => !isLive(x.h)).map(x => $.store.delete(x.key)))
  return all.map(x => x.h).filter(isLive)
}

const loadSnoozes = async ($: Api) => ((await $.store.get(SNOOZE_KEY)) ?? {}) as Snoozes

async function ruleInput($: Api) {
  const now = await $.clock.now()
  return { habits: await loadHabits($, now), now, tempo: weeklyTempo(await read($, quotas), now, await read($, tempoOff)) }
}

async function pickToday($: Api): Promise<void> {
  const picked = pickSuggestion(await ruleInput($), await loadSnoozes($))
  await update($, suggestion, () => picked)
}

/** Apply or Skip: either way the rule stays quiet for 14 days. */
async function settle($: Api, s: Suggestion, how: 'skip' | 'apply'): Promise<void> {
  if (how === 'apply') await $.prompt.fill({ text: s.fill, mode: 'replace' })
  await $.store.set(SNOOZE_KEY, snoozeFor(await loadSnoozes($), s.id, await $.clock.now(), how))
  await update($, suggestion, () => null)
}

async function trackTurn($: Api): Promise<void> {
  const [usage, turns, model] = await Promise.all([$.session.usage(), $.session.turns(), $.session.model()])
  const tokens = usage.context.tokens ?? 0
  await trackHabit($, h => withTurn(h, turns, tokens, model))
}

/** K1/K2 line for the open Audit section: reads every habit record, so it is computed here and not while drawing. */
async function refreshAuditMetrics($: Api): Promise<void> {
  if (!(await read($, openSections)).includes('audit')) return
  const now = await $.clock.now()
  const line = sessionMetricsLine(await loadHabits($, now), now)
  await update($, auditMetrics, () => line)
}

// --- Project memory IO (docs/HANDOFF + DECISIONS + CANONICAL). Opt-in: only repos that have the files.

function gitRun($: Api, root: string, args: string[]): Promise<RunResult> {
  return run($, ['git', '-C', root, ...args], GIT_TIMEOUT_MS)
}

async function repoRoot($: Api, cwd: string): Promise<string | null> {
  const res = await gitRun($, cwd, ['rev-parse', '--show-toplevel'])
  return res.ok && res.out ? res.out : null
}

const baseName = (rel: string) => rel.slice(rel.lastIndexOf('/') + 1)

/**
 * Root of an opted-in repo (has docs/HANDOFF.md or docs/DECISIONS.md), else null.
 * Names compared exactly: Windows `exists` would let an unrelated docs/decisions.md opt a repo in.
 */
async function memoryRoot($: Api, cwd: string): Promise<string | null> {
  const root = await repoRoot($, cwd)
  return root && (await hasMemoryDocs($, root)) ? root : null
}

async function hasMemoryDocs($: Api, dir: string): Promise<boolean> {
  try {
    const names = new Set((await $.fs.list(joinPath(dir, 'docs'))).map(f => f.name))
    return [DOCS.handoff, DOCS.decisions].some(rel => names.has(baseName(rel)))
  } catch {
    return false
  }
}

async function gitFacts($: Api, root: string): Promise<GitFacts> {
  const [head, log, status, diff] = await Promise.all([
    gitRun($, root, ['rev-parse', '--short', 'HEAD']),
    gitRun($, root, ['log', '--oneline', `-${LOG_LINES}`]),
    gitRun($, root, ['status', '--porcelain']),
    gitRun($, root, ['diff', '--shortstat']),
  ])
  return {
    head: head.ok ? head.out : '',
    log: log.ok && log.out ? log.out.split(/\r?\n/) : [],
    dirty: status.ok && status.out ? status.out.split(/\r?\n/).length : 0,
    diffStat: diff.ok ? diff.out : '',
  }
}

async function commitsSince($: Api, root: string, commit: string): Promise<number | null> {
  if (!commit || commit === '-') return null
  const res = await gitRun($, root, ['rev-list', '--count', `${commit}..HEAD`])
  const n = Number.parseInt(res.out, 10)
  return res.ok && Number.isFinite(n) ? n : null
}

// gh would resolve the repo from the process cwd, so name it explicitly from origin.
async function openIssues($: Api, root: string): Promise<{ number: number; title: string }[]> {
  const remote = await gitRun($, root, ['remote', 'get-url', 'origin'])
  const slug = remote.ok ? GITHUB_SLUG.exec(remote.out)?.[1] : undefined
  if (!slug) return []
  const res = await run(
    $,
    ['gh', 'issue', 'list', '-R', slug, '--state', 'open', '--limit', String(ISSUE_LIMIT), '--json', 'number,title'],
    GH_TIMEOUT_MS,
  )
  return res.ok ? parseIssues(res.out) : []
}

/** Session-start context block, or null when the repo has no memory files. */
async function loadMemory($: Api, cwd: string): Promise<string | null> {
  const root = await memoryRoot($, cwd)
  if (!root) return null
  const auto = await autoBlockPath($, root)
  const [curated, autoBlock, decisions, canonical] = await Promise.all([
    readText($, joinPath(root, DOCS.handoff)),
    auto ? readText($, auto) : Promise.resolve(null),
    readText($, joinPath(root, DOCS.decisions)),
    readText($, joinPath(root, DOCS.canonical)),
  ])
  const meta = curated ? parseHandoffMeta(curated) : null
  const handoff = withAutoBlock(curated, autoBlock)
  const [since, issues, now] = await Promise.all([
    commitsSince($, root, meta?.commit ?? ''),
    openIssues($, root),
    $.clock.now(),
  ])
  return buildMemoryContext({ now, handoff, commitsSinceHandoff: since, decisions, canonical, issues })
}

type HandoffResult =
  | { ok: true; summary: string; path: string }
  | { ok: false; reason: string; isEmpty?: boolean }

/** /handoff: haiku rewrites the curated HANDOFF.md; git facts come from git, not the model. */
async function writeHandoff($: Api, cwd: string, transcript: string): Promise<HandoffResult> {
  if (!(await repoRoot($, cwd))) return { ok: false, reason: 'not a git repo' }
  const root = await memoryRoot($, cwd)
  if (!root) return { ok: false, reason: `no ${DOCS.handoff} (to set it up: /init-memory <direction>)` }
  const path = joinPath(root, DOCS.handoff)
  const previous = await readText($, path)
  const res = await $.model.complete({ model: 'haiku', system: HANDOFF_SYSTEM, prompt: handoffPrompt(previous, transcript) })
  if (!res.isAnswered || !res.text.trim()) return { ok: false, reason: 'no summary came back' }
  if (isEmptyHandoff(res.text)) return { ok: false, reason: 'this session has no work to hand over', isEmpty: true }
  const [facts, at] = await Promise.all([gitFacts($, root), $.clock.now()])
  await $.fs.write(path, renderHandoffDoc({ at, author: 'haiku', summary: res.text, git: facts }))
  return { ok: true, summary: res.text.trim(), path: DOCS.handoff }
}

/**
 * Sidecar inside the git dir: git never tracks it, so user requests cannot reach a commit.
 * The common dir, so every worktree of the repo reads and appends to the same file.
 */
async function autoBlockPath($: Api, root: string): Promise<string | null> {
  const res = await gitRun($, root, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  return res.ok && res.out ? joinPath(res.out, AUTO_FILE) : null
}

const AUTO_WRITE_TRIES = 3

/** Parallel sessions share the sidecar: write only over the text this block was merged into, else read again and merge again. */
async function mergeAutoBlock($: Api, path: string, block: string, session: string): Promise<void> {
  for (let i = 0; i < AUTO_WRITE_TRIES; i += 1) {
    // Version before text: a write between the two is then a miss, never a lost block.
    const version = (await $.fs.exists(path)) ? (await $.fs.stat(path)).version : 0
    const previous = version === 0 ? null : await readText($, path)
    if (version === undefined || (version !== 0 && previous === null)) throw new Error(`could not read: ${path}`)
    if ((await $.fs.write(path, appendAutoBlock(previous, block, session), { ifVersion: version })).isSet) return
  }
  throw new Error(`could not write after ${AUTO_WRITE_TRIES} tries, other sessions are writing: ${path}`)
}

/** session.end / session.compact: mechanical block, no model call (end is time-bounded). */
async function writeAutoBlock($: Api, reason: string, prompts: readonly string[]): Promise<void> {
  if (prompts.length === 0) return
  const root = await memoryRoot($, await $.session.cwd())
  if (!root) return
  const auto = await autoBlockPath($, root)
  if (!auto) return
  const handoffPath = joinPath(root, DOCS.handoff)
  const [handoff, facts, at, session] = await Promise.all([
    readText($, handoffPath), gitFacts($, root), $.clock.now(), $.session.id(),
  ])
  const block = renderAutoBlock({ at, reason, prompts: [...prompts], head: facts.head, dirty: facts.dirty, session })
  await mergeAutoBlock($, auto, block, session)
  // Older kit versions wrote the block into HANDOFF.md; take it out before it gets committed.
  if (handoff && hasAutoBlock(handoff)) await $.fs.write(handoffPath, stripAutoBlock(handoff))
}

async function saveAutoBlock($: Api, reason: string, prompts: readonly string[]): Promise<void> {
  try {
    await writeAutoBlock($, reason, prompts)
  } catch (err) {
    // A failed safety-net write must never break compaction or exit; it is still said.
    $.ui.log(`armada: could not write the automatic handoff block (${reason}): ${err instanceof Error ? err.message : String(err)}`)
  }
}

async function saveNote($: Api, id: string, note: Note) {
  await $.store.set(noteKey(id), note)
  await update($, projects, list => list.map(r => (r.id === id ? { ...r, note } : r)))
}

/** One-line card note from the HANDOFF summary headings. */
const noteFromHandoff = (summary: string): string =>
  clip(summary.replace(/^##\s*/gm, '').replace(/\s*\n+\s*/g, ' · '), NOTE_CHARS)

/** The slash commands loaded now, with their descriptions; the previous list when the call fails. */
async function loadedCommands($: Api, previous: readonly CommandEntry[]): Promise<readonly CommandEntry[]> {
  return $.command.list().then(cs => cs.map(({ name, description, source, plugin }) => ({ name, description, source, plugin })), () => previous)
}

async function setSection($: Api, id: string, open: (was: boolean) => boolean): Promise<void> {
  const ids = await update($, openSections, cur => {
    const rest = cur.filter(x => x !== id)
    return open(cur.includes(id)) ? [...rest, id] : rest
  })
  await $.store.set(SECTIONS_STORE_KEY, ids)
  if (id === 'audit') await refreshAuditMetrics($)
}

type KitScan = { readonly stamp: string; readonly status: KitStatus }

/**
 * Kit card (zero tokens). The version comes from two small files and shows at once; drift comes later from
 * install.ps1 -Check, a slow PowerShell scan whose failure leaves the version alone. Never throws.
 */
async function refreshKit($: Api, isForced = false): Promise<void> {
  try {
    const state = await showKitVersion($)
    void skillsCheck($, state)
    if (!state) return
    // Another install since the scan (also one run in the person's own terminal) makes it worthless.
    const stamp = [state.version, state.installed, state.installedAt].join('|')
    await refreshCached<KitScan>($, {
      key: 'kit',
      canShow: v => v.stamp === stamp,
      isFresh: (e, now) => isYoung(e.at, now, KIT_FRESH_MS),
      load: async () => {
        const status = parseKitCheck((await runInstall($, state.kitPath, ['-Check', '-Json'])).stdout)
        return status && { stamp, status: { ...status, version: state.version || status.version, installed: state.installed } }
      },
      show: async v => { await update($, kitStatus, () => v.status) },
    }, isForced)
  } catch {
    // never disturb the session
  }
}

/** Installed and kit version for the header, keeping what an earlier scan found. */
async function showKitVersion($: Api): Promise<KitState | null> {
  const state = await readKitState($)
  if (state) {
    const { version, installed } = state
    await update($, kitStatus, cur => ({ ...(cur ?? { drift: null, review: null, parts: NO_PARTS }), version, installed }))
  }
  return state
}

/** `installed` = what install.ps1 last wrote to the config dir, `version` = what the kit folder holds now ('' when unreadable). */
type KitState = { readonly kitPath: string; readonly installed: string; readonly installedAt: string; readonly version: string }

/** Skill folder names under `dir`; a symlinked skill lists as `other`, so anything but a file counts. */
const skillDirs = async ($: Api, dir: string): Promise<string[]> =>
  (await $.fs.list(dir).catch(() => [])).filter(e => e.kind !== 'file').map(e => e.name)

/** User (config dir) and project (cwd/.claude/skills) skills, marked kit or this-env-only. Silent on any error. */
async function skillsCheck($: Api, state: KitState | null): Promise<void> {
  try {
    const [user, project] = await Promise.all([
      skillDirs($, joinPath(await configDir($), 'skills')),
      skillDirs($, joinPath(await $.session.cwd(), '.claude/skills')),
    ])
    const kit = state
      ? kitSkillNames(await skillDirs($, joinPath(state.kitPath, 'skills')), parseObject(await readText($, joinPath(state.kitPath, 'manifest.json'))))
      : null
    await update($, skills, () => classifySkills(user, project, kit))
  } catch {
    // never disturb the session
  }
}

/** armada-kit.json in the config dir (where the kit is, what was installed) + the kit's own manifest version; null without a kit. */
async function readKitState($: Api): Promise<KitState | null> {
  const dir = await configDir($)
  if (!dir) return null
  const raw = await readText($, joinPath(dir, 'armada-kit.json'))
  if (!raw) return null
  const state = parseObject(raw)
  if (typeof state.kitPath !== 'string' || !state.kitPath) return null
  const manifest = parseObject(await readText($, joinPath(state.kitPath, 'manifest.json')))
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  return { kitPath: state.kitPath, installed: text(state.version), installedAt: text(state.installedAt), version: text(manifest.version) }
}

/** JSON text as an object; {} for a missing, half-written or foreign file (a BOM is fine). */
const parseObject = (raw: string | null): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse((raw ?? '').replace(/^\uFEFF/, ''))
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

const runInstall = async ($: Api, kitPath: string, args: readonly string[], timeoutMs = KIT_TIMEOUT_MS) =>
  $.process.run(
    [await psExe($), '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', joinPath(kitPath, 'install.ps1'), ...args],
    { timeoutMs },
  )

const KIT_SYNC_FAILED = 'Kit sync failed · see the output of install.ps1 -Sync'
const KIT_BUSY = 'The kit is busy · try again when it is done'
const DIRTY_FILES_SHOWN = 5
/** One flag for Sync and Update kit: both write the kit and the config dir. */
let isKitBusy = false

/** Sync: install.ps1 -Sync copies one-sided changes both ways, then the kit is checked again. */
async function syncKit($: Api): Promise<void> {
  if (isKitBusy) {
    await $.ui.toast(KIT_BUSY)
    return
  }
  isKitBusy = true
  try {
    const state = await readKitState($)
    if (!state) return
    await $.ui.toast(kitSyncToast((await runInstall($, state.kitPath, ['-Sync'])).stdout) ?? KIT_SYNC_FAILED)
  } catch {
    await $.ui.toast(KIT_SYNC_FAILED)
  } finally {
    isKitBusy = false
  }
  await refreshKit($, true)
}

const KIT_UPDATE_TIMEOUT_MS = 180_000
const KIT_PULL_TIMEOUT_MS = 60_000
const KIT_UPDATE_FAILED = 'Kit update failed · see the output of install.ps1'

/** Update kit: git pull --ff-only in the kit, then a full install (profile kept, research tools skipped). */
async function updateKit($: Api): Promise<void> {
  if (isKitBusy) {
    await $.ui.toast(KIT_BUSY)
    return
  }
  isKitBusy = true
  try {
    const state = await readKitState($)
    if (!state) {
      await $.ui.toast('Kit not found · run install.ps1 first')
      return
    }
    // A pull over local edits can fail half-way or mix them in; ask for a commit first.
    const status = await run($, ['git', '-C', state.kitPath, 'status', '--porcelain'], GIT_TIMEOUT_MS)
    if (!status.ok) {
      await $.ui.toast(`Could not read the kit status · ${clip(status.err || status.out, 120)}`)
      return
    }
    // run() trims, so the first porcelain line may have lost its leading space.
    const dirty = status.out.split(/\r?\n/).filter(Boolean).map(l => l.replace(/^\s*\S+\s+/, ''))
    if (dirty.length) {
      const more = dirty.length > DIRTY_FILES_SHOWN ? ` +${dirty.length - DIRTY_FILES_SHOWN}` : ''
      await $.ui.toast(`The kit has uncommitted changes, commit first: ${dirty.slice(0, DIRTY_FILES_SHOWN).join(', ')}${more}`)
      return
    }
    await $.ui.toast('Updating the kit…')
    const pull = await $.process.run(['git', '-C', state.kitPath, 'pull', '--ff-only'], { timeoutMs: KIT_PULL_TIMEOUT_MS })
    if (pull.exitCode !== 0) {
      await $.ui.toast(`Could not pull the kit · ${clip(pull.stderr.trim() || pull.stdout.trim(), 120)}`)
      return
    }
    const install = await runInstall($, state.kitPath, ['-SkipResearch'], KIT_UPDATE_TIMEOUT_MS)
    await $.ui.toast(install.exitCode === 0 ? 'Kit updated · changes apply in a new session' : KIT_UPDATE_FAILED)
  } catch {
    await $.ui.toast(KIT_UPDATE_FAILED)
  } finally {
    isKitBusy = false
  }
  await refreshKit($, true)
}

/** First-steps band for a folder not fully set up (zero tokens); "Hide" hides it for that folder for good. */
async function checkSetup($: Api, list: readonly Project[]): Promise<void> {
  const cwd = await $.session.cwd()
  const hidden = ((await $.store.get(SETUP_HIDDEN_KEY)) as string[] | undefined) ?? []
  if (hidden.map(hideKey).includes(hideKey(cwd))) {
    await update($, setupSteps, () => null)
    return
  }
  const root = await repoRoot($, cwd)
  // A folder that is not (or not yet) a git repo still counts its own CLAUDE.md and docs/.
  const base = root ?? cwd
  const steps = firstSteps({
    isRepo: root !== null,
    hasClaudeMd: await fileExists($, joinPath(base, 'CLAUDE.md')),
    hasMemory: await hasMemoryDocs($, base),
    isListed: projectForCwd(cwd, list) !== null,
  })
  await update($, setupSteps, () => steps)
}

async function hideSetup($: Api): Promise<void> {
  const cwd = await $.session.cwd()
  const hidden = ((await $.store.get(SETUP_HIDDEN_KEY)) as string[] | undefined) ?? []
  await $.store.set(SETUP_HIDDEN_KEY, [...hidden, hideKey(cwd)])
  await update($, setupSteps, () => null)
}

/** Audit: puts the saved report in the panel first, then, if a period is pending (once a day), measures the kit state and writes. Quiet. */
async function auditOnStart($: Api, list: ReturnType<typeof parseProjects>): Promise<void> {
  const saved = await loadAuditView($)
  if (saved) await update($, auditView, () => saved)
  const fresh = await runAudit($, list, () => scannedKit($))
  if (fresh) await update($, auditView, () => fresh)
}

/** Kit state for a report: uses the shared scan when it is new, runs one otherwise. */
async function scannedKit($: Api): Promise<KitStatus | null> {
  await refreshKit($)
  return read($, kitStatus)
}

const COMMANDS = [
  { name: 'hub', description: 'Quotas + project state: opens/closes the panel, with a text summary when it opens' },
  { name: 'handoff', description: 'End of session: writes the handoff note docs/HANDOFF.md (only if there was real work)' },
  { name: 'check', description: 'Memory health scan, zero tokens (-Strict, -Gate)', argumentHint: '[-Strict|-Gate]' },
  { name: 'init-memory', description: 'Set up project memory in this repo (once)', argumentHint: '<project direction, one sentence>' },
  { name: 'armada', description: 'Command guide + opens the panel on the guide' },
  { name: 'suggestions', description: 'Suggestions from your habits + counters (zero tokens)' },
  { name: 'brake', description: 'Turns the tempo/BRAKE rule on/off (statusline, suggestion, hive, cache-tax)' },
  { name: 'audit', description: 'Weekly/monthly audit: tool/product balance, repeated lessons, upkeep (zero tokens)' },
]

/** One at a time: a name the person's own skill or command already holds is refused with a throw, and must cost that name only. */
async function registerCommands($: Api): Promise<void> {
  for (const c of COMMANDS) {
    try {
      await $.command.register(c)
    } catch (err) {
      $.ui.log(`armada: could not register /${c.name}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
}

export const register: Register = (on, options) => {
  const optionEntries = optionList(options.projects)
  let lastPrompt = ''
  let recentPrompts: readonly string[] = []
  let startNote: Note | null = null
  let memoryReady: Promise<string | null> = Promise.resolve(null)
  // Slash commands loaded now (other mods register theirs later, so re-read on refresh and /armada).
  let loaded: readonly CommandEntry[] = []

  on('session.start', async ($, e, next) => {
    await registerCommands($)
    await syncTempo($)
    const stored = await $.store.get(SECTIONS_STORE_KEY)
    await update($, openSections, () => (Array.isArray(stored) ? stored.filter((x): x is string => typeof x === 'string') : []))
    const cwd = await $.session.cwd()
    const here = projectForCwd(cwd, await activeList($, optionEntries))
    startNote = here ? (((await $.store.get(noteKey(here.id))) as Note | undefined) ?? null) : null
    // Memory must never block or break a session; a failed read just means no block.
    memoryReady = loadMemory($, cwd).catch(() => null)
    await trackHabit($, h => h)
    const today = dayKey(await $.clock.now())
    const isFirstToday = (await $.store.get(SUGGESTION_DAY_KEY)) !== today
    if (isFirstToday) await $.store.set(SUGGESTION_DAY_KEY, today)
    // $.state outlives a hot reload: drop a suggestion of a rule this version no longer has.
    await update($, suggestion, s => (s?.id === 'brake' ? s : null))
    const list = await activeList($, optionEntries)
    void showKitVersion($).catch(() => null)
    void auditOnStart($, list).catch(() => null)
    void checkSetup($, list).catch(() => null)
    void refreshClaude($).then(() => (isFirstToday ? pickToday($) : undefined)).catch(() => undefined)
    void loadedCommands($, loaded).then(cs => { loaded = cs })
    // A reload keeps the pane up: fill it again.
    void isHubUp($).then(isUp => (isUp ? refreshHub($, optionEntries) : undefined)).catch(() => undefined)
    $.clock.every(REFRESH_MS, () => void tick($, optionEntries).then(async () => {
      loaded = await loadedCommands($, loaded)
    }).catch(() => undefined))
    return next(e)
  })

  on('prompt.submit', ($, e, next) => {
    lastPrompt = e.text
    recentPrompts = [...recentPrompts, e.text].slice(-RECENT_PROMPTS)
    return next(e)
  }).catch(($, e, next) => next(e))

  // Every slash command, for the habit counters; the named handlers below answer them.
  on('command.run', async ($, e, next) => {
    await trackHabit($, h => withCommand(h, e.command))
    return next(e)
  }).catch(($, e, next) => next(e))

  // install.ps1 run by a tool (Sync, Pull, reinstall) changes what the kit row reports: measure again at once.
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    if ((e.tool === 'Bash' || e.tool === 'PowerShell') && /install\.ps1/i.test(e.command)) void refreshKit($, true)
    return result
  }).catch(($, e, next) => next(e))

  // Mechanical safety net for sessions that end without /handoff.
  on('session.compact', async ($, e, next) => {
    if (!e.agentId) await saveAutoBlock($, 'compact', recentPrompts)
    // Compaction rebuilds the system prompt: reload so a HANDOFF written mid-session reaches it.
    if (!e.agentId) memoryReady = $.session.cwd().then(cwd => loadMemory($, cwd)).catch(() => null)
    if (!e.agentId && e.trigger === 'auto') await trackHabit($, h => ({ ...h, autoCompacts: h.autoCompacts + 1 }))
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.end', async ($, e, next) => {
    await saveAutoBlock($, 'end', recentPrompts)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (!e.agentId) await trackTurn($).catch(() => undefined)
    if (!e.agentId) await refreshClaude($, true).catch(() => undefined)
    // A step may have been done this turn (git init, CLAUDE.md, /init-memory): tick it off.
    if (!e.agentId && (await read($, setupSteps))) await checkSetup($, await activeList($, optionEntries)).catch(() => undefined)
    if (e.agentId || e.isAborted || !lastPrompt.trim()) return result
    const here = projectForCwd(await $.session.cwd(), await activeList($, optionEntries))
    if (!here) return result
    const existing = (await $.store.get(noteKey(here.id))) as Note | undefined
    if (existing?.kind === 'handoff' && existing.at > (await $.clock.now()) - HANDOFF_FRESH_MS) return result
    await saveNote($, here.id, { text: autoNoteText(lastPrompt, e.answer), at: await $.clock.now(), kind: 'auto' })
    return result
  })

  // Snapshot taken once per session so the system prompt stays cache-stable.
  // Repo memory (docs/HANDOFF + DECISIONS + CANONICAL) wins; the store note is the fallback.
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    const memory = await memoryReady
    if (memory) {
      return { ...composed, sections: [...composed.sections, { id: 'armada-memory', text: memory, scope: 'session' as const }] }
    }
    if (!startNote) return composed
    const text = `Note left by the previous session in this project (${startNote.kind}): ${startNote.text}`
    return { ...composed, sections: [...composed.sections, { id: 'armada-note', text, scope: 'session' as const }] }
  })

  // /hub toggles: closes the pane when it is up, otherwise opens it with the text summary.
  on('command.run', { command: 'hub' }, async $ => {
    if ((await $.ui.panes()).some(p => p.id === PANE && p.isPlaced)) {
      await $.ui.close({ id: PANE })
      return { text: HUB_CLOSED }
    }
    void openPane($, optionEntries)
    // The text needs projects and quotas only. Codex can take 12 s to answer: its last known row is enough when there is one.
    const codex = await readCache<QuotaRow>($, 'codex')
    await Promise.all([refreshProjects($, optionEntries), refreshClaude($), codex ? putQuota($, codex.value) : refreshCodex($)])
    const list = await activeList($, optionEntries)
    const now = await $.clock.now()
    const qs = await read($, quotas)
    const rows = await read($, projects)
    const qLines = qs.map(q =>
      q.windows.length === 0
        ? `- **${quotaTitle(q)}**: ${q.missing}`
        : `- **${quotaTitle(q)}**: ${q.windows.map(w => `${w.label} ${Math.round(w.percentUsed)}% (${untilTime(w.resetsAt, now)})`).join(' · ')}`,
    )
    const pLines = list.length === 0 ? [`- ${NO_PROJECTS}`] : rows.map(r =>
      r.error
        ? `- **${r.name}**: error — ${r.error}`
        : `- **${r.name}** \`${r.branch}\` ↑${r.ahead}↓${r.behind}, ${r.dirty} changed — last commit ${relTime(r.lastCommitAt, now)}: ${clip(r.lastCommitSubject, 70)}${r.note ? `\n  - left off: ${r.note.text}` : ''}`,
    )
    return { text: ['### AI quotas', ...qLines, '', '### Projects', ...pLines].join('\n') }
  })

  on('command.run', { command: 'handoff' }, async $ => {
    const cwd = await $.session.cwd()
    const here = projectForCwd(cwd, await activeList($, optionEntries))
    // Slash commands and their output are not work; a session of only those has nothing to hand over.
    const msgs = substantiveMessages(await $.session.messages()).slice(-HANDOFF_MESSAGES)
    if (!msgs.some(m => m.role === 'user')) {
      return { text: 'No handoff written: there was no real work in this session (only commands). Run `/handoff` again when the work is done.' }
    }
    const transcript = redact(msgs.map(m => `${m.role}: ${clip(m.text, MESSAGE_CHARS)}`).join('\n'))
    const doc: HandoffResult = await writeHandoff($, cwd, transcript).catch(err => ({ ok: false as const, reason: clip(String(err), 120) }))
    if (doc.ok) {
      recentPrompts = []
      if (here) await saveNote($, here.id, { text: noteFromHandoff(doc.summary), at: await $.clock.now(), kind: 'handoff' })
      return { text: `**${here?.name ?? 'Project'}** → \`${doc.path}\` updated (by: haiku, git facts from the tool):\n\n${doc.summary}` }
    }
    if (doc.isEmpty || !here) return { text: `No handoff written: ${doc.reason}.` }
    // Repo has no memory files yet: keep the short card note so /handoff still helps.
    // Since 2.1.327 a usage limit throws instead of waiting: same answer as an unanswered call.
    const res = await $.model.complete({
      model: 'haiku',
      system: 'Write in the language the user writes in. At most 3 short bullets: what was done, where it stopped, the next step. No heading.',
      prompt: transcript,
    }).catch(() => null)
    if (!res?.isAnswered) return { text: 'No summary came back; the note is unchanged.' }
    await saveNote($, here.id, { text: clip(res.text, NOTE_CHARS), at: await $.clock.now(), kind: 'handoff' })
    return { text: `**${here.name}**: handoff note saved to the panel (${doc.reason}):\n\n${res.text}` }
  })

  on('command.run', { command: 'check' }, async ($, e) => {
    const root = await repoRoot($, await $.session.cwd())
    if (!root) return { text: 'Check not run: this folder is not a git repo.' }
    const { flags, rejected } = parseCheckArgs(e.args)
    const [res, hasMemory] = await Promise.all([runMemory($, ['check', root, ...flags]), memoryRoot($, root)])
    if (!res.ok) return { text: `The check did not run: ${res.reason}.` }
    const notes = [
      rejected.length ? `Ignored argument: ${rejected.join(' ')} (valid: -Strict, -Gate).` : '',
      res.exitCode !== 0 ? `Exit code ${res.exitCode} (there is a blocking violation).` : '',
      hasMemory ? 'To fix the warnings: `/cleanup`.' : 'This repo has no project memory: `/init-memory <project direction>`.',
    ].filter(Boolean)
    return { text: ['```text', res.out || '(no output)', '```', ...notes].join('\n') }
  })

  on('command.run', { command: 'init-memory' }, async ($, e) => {
    const direction = parseDirection(e.args)
    if (!direction) return { text: 'Usage: `/init-memory <project direction, one sentence>`. Example: `/init-memory Mobile puzzle game, first release in December`.' }
    const root = await repoRoot($, await $.session.cwd())
    if (!root) return { text: 'Not set up: this folder is not a git repo.' }
    const res = await runMemory($, ['init', root, '-Direction', direction])
    if (!res.ok) return { text: `Not set up: ${res.reason}.` }
    const tail = res.exitCode === 0
      ? 'Existing files were left alone. Next: `/check`, and `/handoff` at the end of the session.'
      : `Exit code ${res.exitCode}: check the output.`
    await checkSetup($, await activeList($, optionEntries)).catch(() => undefined)
    return { text: ['```text', res.out || '(no output)', '```', tail].join('\n') }
  })

  on('command.run', { command: 'armada' }, async $ => {
    loaded = await loadedCommands($, loaded)
    void openPane($, optionEntries)
    await setSection($, 'help', () => true)
    return { text: helpText(helpItems(loaded)) }
  })

  on('command.run', { command: 'brake' }, async $ => ({
    text: (await toggleTempo($))
      ? 'Tempo is **off**: statusline shows `tempo:off`, no BRAKE suggestion or warning (the 5h 80% rule stays). Run `/brake` again to turn it on.'
      : 'Tempo is **on**: the BRAKE rule applies again.',
  }))

  on('command.run', { command: 'suggestions' }, async $ => ({ text: suggestionsText(await ruleInput($), await loadSnoozes($)) }))

  on('command.run', { command: 'audit' }, async $ => {
    const fresh = await runAudit($, await activeList($, optionEntries), () => scannedKit($), true).catch(() => null)
    if (fresh) await update($, auditView, () => fresh)
    const view = fresh ?? (await read($, auditView))
    return { text: view ? auditText(view, await configDir($)) : 'No audit report yet (config folder not found).' }
  })

  on('ui.close', async ($, e, next) => {
    const result = await next(e)
    if (e.id !== PANE) return result
    await update($, hubOpen, () => false)
    return result
  }).catch(($, e, next) => next(e))

  // Band: the setup steps on their own rows; the ⌂ hub pill sits right in the shared
  // prompt row (bar.ts). 💡 marks a waiting suggestion (it lives in the pane).
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const below = await next(e)
    if (e.props.hasSurvey) return below
    const el = $.ui.resolve(e)
    const { Box, Button, Text } = el
    const [isUp, s, steps, isTempoOffNow] = await Promise.all([read($, hubOpen), read($, suggestion), read($, setupSteps), read($, tempoOff)])
    const mark = s && !isUp ? ' 💡' : ''
    const setup = steps ? (
      <Box key="armada-setup" flexDirection="column">
        <Box key="setup-head" gap={1}>
          <Text bold color="claude">{FIRST_STEPS_TITLE}</Text>
          <Button key="setup-hide" plain label="Hide" onPress={() => void hideSetup($)} />
        </Box>
        {steps.map((st, i) => <Text key={st.key} dimColor={st.isDone}>{`${st.isDone ? '✓' : '○'} ${i + 1}. ${st.text}`}</Text>)}
        <Text key="setup-foot" dimColor>{FIRST_STEPS_FOOTER}</Text>
      </Box>
    ) : null
    const hub = (
      <Box key="hub" gap={1}>
        <Button key="tempo-toggle" plain label={isTempoOffNow ? 'tempo off' : 'tempo on'} onPress={() => void toggleTempo($)} />
        <Button key="hub-toggle" label={isUp ? '⌂ hub ×' : `⌂ hub${mark}`} variant={isUp ? 'primary' : undefined} onPress={() => toggleHub($, optionEntries)} />
      </Box>
    )
    return <Box flexDirection="column">{setup}{withBar(below, hub, 'right')}</Box>
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const el = $.ui.resolve(e)
    const { Box, Button, Text } = el
    const kit = await read($, kitStatus)
    const layout = layoutOf(e.props.bodyColumns || DEFAULT_COLUMNS, e.surface !== 'terminal')
    // A dialog or search has the keys: show only the title line, nothing pressable under it.
    if (e.props.isPromptCovered) return <Box paddingX={1}>{header(el, layout, { kit, state: '' }, null)}</Box>
    // shortcut: the mobile surface has no Input, so no add form there; upgrade when it gets one.
    const Input = 'Input' in el ? el.Input : null
    const now = await $.clock.now()
    const [qs, rows, at, isBusy, isTempoOffNow, total, isAdding, addError] = await Promise.all([
      read($, quotas), read($, projects), read($, refreshedAt), read($, isRefreshing), read($, tempoOff),
      read($, projectTotal), read($, projectAddOpen), read($, projectError),
    ])
    const [openIds, openedRows, openedUsage, spent, history, s, audit, metrics, skillRows] = await Promise.all([
      read($, openSections), read($, openProjects), read($, openUsage), read($, dailyUsage), read($, usageHistory),
      read($, suggestion), read($, auditView), read($, auditMetrics), read($, skills),
    ])
    const isOpen = (id: string) => openIds.includes(id)
    const flip = (id: string) => () => void setSection($, id, was => !was)
    const flipIn = (ids: string[], id: string) => (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id])
    const dayTotal = spent ? dailyTotal(spent.providers) : 0
    const config = audit && isOpen('audit') ? await configDir($) : ''
    const paths = audit && config ? [reportPath(config, audit.week.span.key), reportPath(config, audit.month.span.key)] : []
    const age = isBusy ? 'refreshing…' : at ? relTime(at, now) : ''
    const state = [isTempoOffNow ? 'tempo off' : '', age].filter(Boolean).join(' · ')
    const system = { kit, skills: skillRows, audit, paths, metrics }
    return (
      <Box flexDirection="column" paddingX={1} rowGap={layout.isGraphic ? 1 : 0}>
        {header(el, layout, { kit, state }, () => refreshHub($, optionEntries, true))}
        {suggestionCard(el, layout, s, {
          apply: () => { if (s) void settle($, s, 'apply') },
          skip: () => { if (s) void settle($, s, 'skip') },
        })}
        {quotaCards(el, layout, qs, claudeTempo(qs, now, isTempoOffNow), now, isTempoOffNow)}
        {spendCard(el, layout, spent ? spent.providers : null, dayTotal, spent && history ? withToday(history.days, spent.date, dayTotal) : [], at && !isBusy ? 'unreadable (needs node)' : 'reading…', now, openedUsage, id => () => void update($, openUsage, ids => flipIn(ids, id)))}
        {projectsCard(el, layout, rows, total === 0 ? NO_PROJECTS : 'reading…', now, openedRows, {
          toggle: id => () => void update($, openProjects, ids => flipIn(ids, id)),
          remove: r => () => void removeProject($, optionEntries, r.id, r.name),
          add: Input && !isAdding ? () => void update($, projectAddOpen, () => true) : null,
        })}
        {Input && isAdding ? (
          <Box key="proj-add-form" gap={1} paddingX={2}>
            <Input key="proj-add-input" placeholder="Name=Path  (e.g. Game=D:/game)" autoFocus submitLabel="add" onSubmit={(text: string) => void addProject($, optionEntries, text)} />
            <Button key="proj-add-cancel" plain label="Cancel" onPress={() => void closeAdd($)} />
          </Box>
        ) : null}
        {addError ? <Box key="proj-add-error" paddingX={2}><Text color="error">{addError}</Text></Box> : null}
        {toolRow(el, layout, system, isOpen, flip)}
        {toolCards(el, layout, system, isOpen('help') ? helpItems(loaded) : [], isOpen, {
          sync: () => void syncKit($),
          update: () => void updateKit($),
          pick: text => void $.prompt.fill({ text, mode: 'replace' }),
        })}
      </Box>
    )
  })
}
