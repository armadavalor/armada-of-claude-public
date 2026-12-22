import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { DailyUsage, FirstStep, Note, ProjectRow, QuotaRow, UsageHistory } from '../types'
import { BAR_MAX, BAR_MIN, BAR_RESERVED, helpBlock, kitBlock, projectCard, quotaBlock, skillsBlock, trendRow, usageBlock } from './cards'
import { type Alerts, alertState, alertToasts, badgeItems, badgeStrip, calm, chip, compactParts, section } from './viz'
import { contextHighRow, suggestionRow } from './brief'
import { withBar } from './bar'
import { FIRST_STEPS_FOOTER, FIRST_STEPS_TITLE, firstSteps, hideKey } from './firstSteps'
import {
  BIG_SESSION_TOKENS, HABIT_PREFIX, RETENTION_MS, dayKey, newHabit, parseHabit, parsePrefs, pickSuggestion,
  sessionMetricsLine, snoozeFor, suggestionsText, weeklyTempo, withCommand, withTurn,
} from './habits'
import type { SessionHabit, Snoozes, Suggestion } from './habits'
import type { CommandEntry } from './help'
import { helpItems, helpText, parseKontrolArgs, parseYon } from './help'
import {
  autoNoteText,
  claudeQuota,
  clip,
  addToLayer,
  dailyTotal,
  effectiveProjects,
  fmtTokens,
  liveLimits,
  parseCodexAppServer,
  parseCodexLine,
  parseDailySeries,
  parseDailyUsage,
  parseGitStatus,
  optionList,
  kitSyncToast,
  parseKitCheck,
  parseLastCommit,
  parseProjectInput,
  parseProjects,
  isKitBehind,
  kitVersionLabel,
  projectForCwd,
  relTime,
  removeFromLayer,
  untilTime,
  classifySkills,
  kitSkillNames,
} from './lib'
import type { ClaudeLimit, KitStatus, Project, ProjectLayer, SkillRow } from './lib'
import {
  AUTO_FILE,
  DEVIR_SYSTEM,
  DOCS,
  GITHUB_SLUG,
  ISSUE_LIMIT,
  appendAutoBlock,
  buildMemoryContext,
  devirPrompt,
  hasAutoBlock,
  isEmptyDevir,
  parseDevirMeta,
  parseIssues,
  redact,
  renderAutoBlock,
  renderDevirDoc,
  stripAutoBlock,
  substantiveMessages,
  withAutoBlock,
} from './memory'
import type { GitFacts } from './memory'

import { configDir, fileExists, isTempoOff, joinPath, readText, run, runHafiza, tempoFlagPath } from './io'
import type { Api, RunResult } from './io'
import { denetimBlock } from './denetimCard'
import { denetimText, loadDenetimView, reportPath, runDenetim } from './denetimIo'
import type { DenetimView } from './denetimIo'

const PANE = 'armada'
const TITLE = 'Armada of Claude'
const NO_PROJECTS = 'proje yok: PROJELER kartında “+ Proje ekle” (ya da claude plugin configure armada@inline)'
const HUB_CLOSED = 'Hub paneli kapandı; yeniden açmak için /hub.'
const REFRESH_MS = 5 * 60_000
const TAIL_BYTES = 3_000_000
const DEVIR_MESSAGES = 30
const RECENT_PROMPTS = 5
const NOTE_CHARS = 400
const DEVIR_FRESH_MS = 30 * 60_000
const GIT_TIMEOUT_MS = 10_000
const GH_TIMEOUT_MS = 5_000
const LOG_LINES = 5
const MESSAGE_CHARS = 600
const KIT_TIMEOUT_MS = 20_000
const SECTIONS_STORE_KEY = 'openSections'
const SETUP_HIDDEN_KEY = 'firstStepsHidden'
const PROJECTS_ADDED_KEY = 'projectsAdded'
const PROJECTS_HIDDEN_KEY = 'projectsHidden'
const CLAUDE_LIMITS_KEY = 'claudeLimits'
const USAGE_TIMEOUT_MS = 30_000
const USAGE_SCRIPT = 'scripts/daily-usage.mjs'
const TREND_DAYS = 14
/** The 14-day scan reads every transcript (~13 s), so it reruns at most this often. */
const TREND_REFRESH_MS = 30 * 60_000

const kitStatus = atom({ plugin: 'armada', key: 'kitStatus' } as const, null as KitStatus | null)
const skills = atom({ plugin: 'armada', key: 'skills' } as const, null as SkillRow[] | null)
const denetim = atom({ plugin: 'armada', key: 'denetim' } as const, null as DenetimView | null)
const projects = atom({ plugin: 'armada', key: 'projects' } as const, [])
const quotas = atom({ plugin: 'armada', key: 'quotas' } as const, [])
const alerts = atom({ plugin: 'armada', key: 'alerts' } as const, { fren: false, five: false } as Alerts)
const refreshedAt = atom({ plugin: 'armada', key: 'refreshedAt' } as const, 0)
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
const contextHigh = atom({ plugin: 'armada', key: 'contextHigh' } as const, false)
/** How many projects the effective list has (rows load later); set whenever the list is read. */
const projectTotal = atom({ plugin: 'armada', key: 'projectTotal' } as const, 0)
const projectAddOpen = atom({ plugin: 'armada', key: 'projectAddOpen' } as const, false)
/** One line shown in the PROJELER card when the last add/remove was refused. */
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

async function git($: Api, root: string, args: string[]) {
  const res = await $.process.run(['git', '-C', root, ...args], { timeoutMs: 10_000 })
  if (res.exitCode !== 0) throw new Error(clip(res.stderr || `git ${args[0]} çıkış ${res.exitCode}`, 80))
  return res.stdout
}

async function loadProject($: Api, p: Project): Promise<ProjectRow> {
  const note = ((await $.store.get(noteKey(p.id))) as Note | undefined) ?? null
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
    if (!dir) return missing('oturum dosyası yok')
    const files = (await $.fs.list(dir))
      .filter(e => e.kind === 'file' && e.name.startsWith('rollout-') && e.name.endsWith('.jsonl'))
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
    if (!files[0]) return missing('oturum dosyası yok')
    const res = await powershell($, CODEX_TAIL_PS(`${dir}/${files[0].name}`))
    return parseCodexLine(res.stdout.trim()) ?? missing('son oturumda kota satırı yok')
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

/** Per-day totals for the sparkline; runs beside refresh() so the slow scan never holds the hub. */
async function refreshTrend($: Api, now: number) {
  const last = await read($, usageHistory)
  if (last && now - last.at < TREND_REFRESH_MS) return
  const root = $.plugin.root.replace(/[\\/]\.claude-plugin[\\/]?$/, '')
  try {
    const res = await $.process.run(['node', joinPath(root, USAGE_SCRIPT), '--days', String(TREND_DAYS)], { timeoutMs: USAGE_TIMEOUT_MS })
    const days = res.exitCode === 0 ? parseDailySeries(res.stdout) : null
    if (days) await update($, usageHistory, () => ({ days, at: now }))
  } catch {
    // keep the last series; the next refresh retries
  }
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

/** "+ Proje ekle" submit: validates, stores in the panel layer, refreshes the card. The refusal is one line in the card. */
async function addProject($: Api, optionEntries: readonly string[], text: string): Promise<void> {
  const parsed = parseProjectInput(text)
  if ('error' in parsed) return void (await update($, projectError, () => parsed.error))
  const { project } = parsed
  const layer = await loadLayer($)
  const current = effectiveProjects(optionEntries, layer)
  if (current.some(p => p.id === project.id)) {
    return void (await update($, projectError, () => `“${project.name}” zaten listede`))
  }
  // A hidden option project comes back with its own path (shortcut: the typed path is ignored then).
  const isHiddenOption = layer.hidden.includes(project.id) && parseProjects(optionEntries).some(o => o.id === project.id)
  if (!isHiddenOption && !(await fileExists($, project.root))) {
    return void (await update($, projectError, () => `Yol yok: ${project.root}`))
  }
  await saveLayer($, addToLayer(layer, optionEntries, project))
  await update($, projectError, () => '')
  await update($, projectAddOpen, () => false)
  await refreshActive($, optionEntries)
}

/** "çıkar": asks first, then drops/hides the project from the panel only; nothing on disk or in settings changes. */
async function removeProject($: Api, optionEntries: readonly string[], id: string, name: string): Promise<void> {
  const answer = await $.ui.ask(`“${name}” panelden çıkarılsın mı? Diskten ve ayarlardan hiçbir şey silinmez.`, ['Çıkar', 'Vazgeç'])
  if (answer !== 'Çıkar') return
  await saveLayer($, removeFromLayer(await loadLayer($), optionEntries, id))
  await update($, projectError, () => '')
  const left = (await read($, projects)).filter(r => r.id !== id)
  await update($, projects, () => left)
  await update($, projectTotal, () => left.length)
}

async function refreshActive($: Api, optionEntries: readonly string[]): Promise<void> {
  await refresh($, await activeList($, optionEntries))
}

async function closeAdd($: Api): Promise<void> {
  await update($, projectAddOpen, () => false)
  await update($, projectError, () => '')
}

async function refresh($: Api, list: readonly Project[]) {
  await update($, projectTotal, () => list.length)
  const now = await $.clock.now()
  void refreshTrend($, now)
  const [rows, usage, codex, spent] = await Promise.all([
    Promise.all(list.map(p => loadProject($, p))),
    $.session.usage().catch(() => null),
    codexQuota($),
    loadDailyUsage($, now),
  ])
  const claude = await claudeRow($, usage?.rateLimits ?? [], now)
  const antigravity: QuotaRow = {
    provider: 'Antigravity',
    windows: [],
    asOf: null,
    missing: 'yerel kota kaynağı yok (faz 2)',
  }
  await update($, projects, () => rows)
  await update($, quotas, () => [claude, codex, antigravity])
  await notifyThresholds($)
  await update($, refreshedAt, () => now)
  if (spent) await update($, dailyUsage, () => spent)
}

const LIVE_QUOTAS = new Set(['Claude', 'Codex'])

/** ↻ on one quota row: re-reads only that provider, the rest of the hub stays as it is. */
async function refreshQuota($: Api, provider: string) {
  const row = provider === 'Codex'
    ? await codexQuota($)
    : await claudeRow($, (await $.session.usage().catch(() => null))?.rateLimits ?? [], await $.clock.now())
  await update($, quotas, rows => rows.map(r => (r.provider === row.provider ? row : r)))
  await notifyThresholds($)
}

/** Toasts each threshold once per crossing: the last seen state lives in an atom, so a refresh above it stays quiet. */
async function notifyThresholds($: Api) {
  const cur = alertState(await read($, quotas), await $.clock.now(), await read($, tempoOff))
  const prev = await read($, alerts)
  await update($, alerts, () => cur)
  for (const text of alertToasts(prev, cur)) $.ui.toast(text)
}

/** Live limits are cached; a new session shows the last ones (with their age) until its first answer. */
async function claudeRow($: Api, limits: readonly ClaudeLimit[], now: number): Promise<QuotaRow> {
  if (limits.length > 0) {
    await $.store.set(CLAUDE_LIMITS_KEY, { limits: [...limits], at: now })
    return claudeQuota(limits, now)
  }
  const cached = (await $.store.get(CLAUDE_LIMITS_KEY)) as CachedLimits | undefined
  const live = cached ? liveLimits(cached.limits, now) : []
  return cached && live.length > 0 ? claudeQuota(live, now, cached.at) : claudeQuota([], now)
}

async function openPane($: Api) {
  const opened = await $.ui.open({ id: PANE, title: TITLE })
  // Unasked opens may wait undrawn (isPlaced false): the toggle must not read that as "up".
  await update($, hubOpen, () => opened.isPlaced)
  return opened
}

/** Close only a pane that is actually drawn; an open-but-undrawn one is opened again (asked = placed). */
async function toggleHub($: Api): Promise<void> {
  const pane = (await $.ui.panes()).find(p => p.id === PANE)
  if (pane?.isPlaced) await $.ui.close({ id: PANE })
  else await openPane($)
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
const PREFS_KEY = 'prefs'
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

const loadPrefs = async ($: Api) => parsePrefs(await $.store.get(PREFS_KEY))
const loadSnoozes = async ($: Api) => ((await $.store.get(SNOOZE_KEY)) ?? {}) as Snoozes

async function ruleInput($: Api) {
  const now = await $.clock.now()
  return { habits: await loadHabits($, now), now, prefs: await loadPrefs($), tempo: weeklyTempo(await read($, quotas), now, await read($, tempoOff)) }
}

async function pickToday($: Api): Promise<void> {
  const picked = pickSuggestion(await ruleInput($), await loadSnoozes($))
  await update($, suggestion, () => picked)
}

/** Uygula or Geç: either way the rule stays quiet for 14 days. */
async function settle($: Api, s: Suggestion, how: 'gec' | 'uygula'): Promise<void> {
  if (how === 'uygula' && s.apply.kind === 'fill') await $.prompt.fill({ text: s.apply.text, mode: 'replace' })
  if (how === 'uygula' && s.apply.kind === 'pref') await $.store.set(PREFS_KEY, { ...(await loadPrefs($)), [s.apply.key]: s.apply.value })
  await $.store.set(SNOOZE_KEY, snoozeFor(await loadSnoozes($), s.id, await $.clock.now(), how))
  await update($, suggestion, () => null)
}

async function trackTurn($: Api): Promise<void> {
  const [usage, turns, model] = await Promise.all([$.session.usage(), $.session.turns(), $.session.model()])
  const tokens = usage.context.tokens ?? 0
  await trackHabit($, h => withTurn(h, turns, tokens, model))
  if ((await loadPrefs($)).contextWarn) await update($, contextHigh, () => tokens > BIG_SESSION_TOKENS)
}

// --- Project memory IO (docs/DEVIR + KARARLAR + KANONIK). Opt-in: only repos that have the files.

function gitRun($: Api, root: string, args: string[]): Promise<RunResult> {
  return run($, ['git', '-C', root, ...args], GIT_TIMEOUT_MS)
}

async function repoRoot($: Api, cwd: string): Promise<string | null> {
  const res = await gitRun($, cwd, ['rev-parse', '--show-toplevel'])
  return res.ok && res.out ? res.out : null
}

const baseName = (rel: string) => rel.slice(rel.lastIndexOf('/') + 1)

/**
 * Root of an opted-in repo (has docs/DEVIR.md or docs/KARARLAR.md), else null.
 * Names compared exactly: Windows `exists` would let an unrelated docs/kararlar.md opt a repo in.
 */
async function memoryRoot($: Api, cwd: string): Promise<string | null> {
  const root = await repoRoot($, cwd)
  return root && (await hasMemoryDocs($, root)) ? root : null
}

async function hasMemoryDocs($: Api, dir: string): Promise<boolean> {
  try {
    const names = new Set((await $.fs.list(joinPath(dir, 'docs'))).map(f => f.name))
    return [DOCS.devir, DOCS.kararlar].some(rel => names.has(baseName(rel)))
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
  const [curated, autoBlock, kararlar, kanonik] = await Promise.all([
    readText($, joinPath(root, DOCS.devir)),
    auto ? readText($, auto) : Promise.resolve(null),
    readText($, joinPath(root, DOCS.kararlar)),
    readText($, joinPath(root, DOCS.kanonik)),
  ])
  const meta = curated ? parseDevirMeta(curated) : null
  const devir = withAutoBlock(curated, autoBlock)
  const [since, issues, now] = await Promise.all([
    commitsSince($, root, meta?.commit ?? ''),
    openIssues($, root),
    $.clock.now(),
  ])
  return buildMemoryContext({ now, devir, commitsSinceDevir: since, kararlar, kanonik, issues })
}

type DevirResult =
  | { ok: true; summary: string; path: string }
  | { ok: false; reason: string; isEmpty?: boolean }

/** /devir: haiku rewrites the curated DEVIR.md; git facts come from git, not the model. */
async function writeDevir($: Api, cwd: string, transcript: string): Promise<DevirResult> {
  if (!(await repoRoot($, cwd))) return { ok: false, reason: 'git deposu değil' }
  const root = await memoryRoot($, cwd)
  if (!root) return { ok: false, reason: `${DOCS.devir} yok (kurmak için: /kur <yön>)` }
  const path = joinPath(root, DOCS.devir)
  const previous = await readText($, path)
  const res = await $.model.complete({ model: 'haiku', system: DEVIR_SYSTEM, prompt: devirPrompt(previous, transcript) })
  if (!res.isAnswered || !res.text.trim()) return { ok: false, reason: 'özet alınamadı' }
  if (isEmptyDevir(res.text)) return { ok: false, reason: 'oturumda devredilecek iş yok', isEmpty: true }
  const [facts, at] = await Promise.all([gitFacts($, root), $.clock.now()])
  await $.fs.write(path, renderDevirDoc({ at, author: 'haiku', summary: res.text, git: facts }))
  return { ok: true, summary: res.text.trim(), path: DOCS.devir }
}

/**
 * Sidecar inside the git dir: git never tracks it, so user requests cannot reach a commit.
 * The common dir, so every worktree of the repo reads and appends to the same file.
 */
async function autoBlockPath($: Api, root: string): Promise<string | null> {
  const res = await gitRun($, root, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  return res.ok && res.out ? joinPath(res.out, AUTO_FILE) : null
}

/** session.end / session.compact: mechanical block, no model call (end is time-bounded). */
async function writeAutoBlock($: Api, reason: string, prompts: readonly string[]): Promise<void> {
  if (prompts.length === 0) return
  const root = await memoryRoot($, await $.session.cwd())
  if (!root) return
  const auto = await autoBlockPath($, root)
  if (!auto) return
  const devirPath = joinPath(root, DOCS.devir)
  const [devir, previous, facts, at, session] = await Promise.all([
    readText($, devirPath), readText($, auto), gitFacts($, root), $.clock.now(), $.session.id(),
  ])
  const block = renderAutoBlock({ at, reason, prompts: [...prompts], head: facts.head, dirty: facts.dirty, session })
  await $.fs.write(auto, appendAutoBlock(previous, block, session))
  // Older kit versions wrote the block into DEVIR.md; take it out before it gets committed.
  if (devir && hasAutoBlock(devir)) await $.fs.write(devirPath, stripAutoBlock(devir))
}

async function saveAutoBlock($: Api, reason: string, prompts: readonly string[]): Promise<void> {
  try {
    await writeAutoBlock($, reason, prompts)
  } catch {
    // A failed safety-net write must never break compaction or exit.
  }
}

async function saveNote($: Api, id: string, note: Note) {
  await $.store.set(noteKey(id), note)
  await update($, projects, list => list.map(r => (r.id === id ? { ...r, note } : r)))
}

/** One-line card note from the DEVIR summary headings. */
const noteFromDevir = (summary: string): string =>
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
}

/** Header kit version as a chip: green when installed matches the kit, amber when ⬆ Kiti güncelle is due. */
const versionChip = (el: Parameters<typeof chip>[0], kit: KitStatus | null) => {
  const label = kitVersionLabel(kit)
  return label ? chip(el, label, isKitBehind(kit) ? 'warning' : 'success') : null
}

/** Kit drift/staleness (zero tokens): armada-kit.json names the kit, install.ps1 -Check -Json reports. Silent on any error. */
async function kitCheck($: Api): Promise<void> {
  try {
    const state = await readKitState($)
    void skillsCheck($, state)
    if (!state) return
    const status = parseKitCheck((await runInstall($, state.kitPath, ['-Check', '-Json'])).stdout)
    if (status) await update($, kitStatus, () => ({ ...status, installed: state.installed }))
  } catch {
    // never disturb the session
  }
}

type KitState = { readonly kitPath: string; readonly installed: string }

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
      ? kitSkillNames(await skillDirs($, joinPath(state.kitPath, 'skills')), JSON.parse((await readText($, joinPath(state.kitPath, 'manifest.json'))) || '{}'))
      : null
    await update($, skills, () => classifySkills(user, project, kit))
  } catch {
    // never disturb the session
  }
}

/** armada-kit.json in the config dir: where the kit is and which version was installed; null when absent. */
async function readKitState($: Api): Promise<KitState | null> {
  const dir = await configDir($)
  if (!dir) return null
  const raw = await readText($, joinPath(dir, 'armada-kit.json'))
  if (!raw) return null
  const state = JSON.parse(raw) as { kitPath?: unknown; version?: unknown }
  if (typeof state.kitPath !== 'string' || !state.kitPath) return null
  return { kitPath: state.kitPath, installed: typeof state.version === 'string' ? state.version : '' }
}

const runInstall = async ($: Api, kitPath: string, args: readonly string[], timeoutMs = KIT_TIMEOUT_MS) =>
  $.process.run(
    [await psExe($), '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', joinPath(kitPath, 'install.ps1'), ...args],
    { timeoutMs },
  )

const KIT_SYNC_FAILED = 'Kit eşitlenemedi · install.ps1 -Sync çıktısına bak'
const KIT_BUSY = 'Kit işlemi sürüyor · bitince yeniden dene'
const DIRTY_FILES_SHOWN = 5
/** One flag for ⇄ Eşitle and ⬆ Kiti güncelle: both write the kit and the config dir. */
let isKitBusy = false

/** ⇄ Eşitle: install.ps1 -Sync copies one-sided changes both ways, then the kit is checked again. */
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
  await kitCheck($)
}

const KIT_UPDATE_TIMEOUT_MS = 180_000
const KIT_PULL_TIMEOUT_MS = 60_000
const KIT_UPDATE_FAILED = 'Kit güncellenemedi · install.ps1 çıktısına bak'

/** ⬆ Kiti güncelle: git pull --ff-only in the kit, then a full install (profile kept, research tools skipped). */
async function updateKit($: Api): Promise<void> {
  if (isKitBusy) {
    await $.ui.toast(KIT_BUSY)
    return
  }
  isKitBusy = true
  try {
    const state = await readKitState($)
    if (!state) {
      await $.ui.toast('Kit bulunamadı · önce install.ps1 çalıştır')
      return
    }
    // A pull over local edits can fail half-way or mix them in; ask for a commit first.
    const status = await run($, ['git', '-C', state.kitPath, 'status', '--porcelain'], GIT_TIMEOUT_MS)
    if (!status.ok) {
      await $.ui.toast(`Kit durumu okunamadı · ${clip(status.err || status.out, 120)}`)
      return
    }
    // run() trims, so the first porcelain line may have lost its leading space.
    const dirty = status.out.split(/\r?\n/).filter(Boolean).map(l => l.replace(/^\s*\S+\s+/, ''))
    if (dirty.length) {
      const more = dirty.length > DIRTY_FILES_SHOWN ? ` +${dirty.length - DIRTY_FILES_SHOWN}` : ''
      await $.ui.toast(`Kitte commit'lenmemiş değişiklik var, önce commit et: ${dirty.slice(0, DIRTY_FILES_SHOWN).join(', ')}${more}`)
      return
    }
    await $.ui.toast('Kit güncelleniyor…')
    const pull = await $.process.run(['git', '-C', state.kitPath, 'pull', '--ff-only'], { timeoutMs: KIT_PULL_TIMEOUT_MS })
    if (pull.exitCode !== 0) {
      await $.ui.toast(`Kit çekilemedi · ${clip(pull.stderr.trim() || pull.stdout.trim(), 120)}`)
      return
    }
    const install = await runInstall($, state.kitPath, ['-SkipResearch'], KIT_UPDATE_TIMEOUT_MS)
    await $.ui.toast(install.exitCode === 0 ? 'Kit güncellendi · değişiklikler yeni oturumda' : KIT_UPDATE_FAILED)
  } catch {
    await $.ui.toast(KIT_UPDATE_FAILED)
  } finally {
    isKitBusy = false
  }
  await kitCheck($)
}

/** First-steps band for a folder not fully set up (zero tokens); "Gizle" hides it for that folder for good. */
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

/** Denetim: önce kayıtlı raporu panele koyar, kit drift'i ölçülünce bekleyen dönemleri yazar. Sessiz. */
async function auditOnStart($: Api, list: ReturnType<typeof parseProjects>): Promise<void> {
  const saved = await loadDenetimView($)
  if (saved) await update($, denetim, () => saved)
  await kitCheck($)
  const fresh = await runDenetim($, list, await read($, kitStatus))
  if (fresh) await update($, denetim, () => fresh)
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
    await $.command.register({ name: 'hub', description: 'Kotalar + proje durumu: paneli açar/kapatır, açarken metin özeti verir' })
    await $.command.register({ name: 'devir', description: 'Oturum sonu: docs/DEVIR.md devir notunu yazar (yalnız iş konuşulduysa)' })
    await $.command.register({ name: 'kontrol', description: 'Hafıza sağlık taraması, sıfır token (-Strict, -Kapi)', argumentHint: '[-Strict|-Kapi]' })
    await $.command.register({ name: 'kur', description: 'Bu repoya proje hafızasını kur (bir kez)', argumentHint: '<projenin yönü, tek cümle>' })
    await $.command.register({ name: 'armada', description: 'Komut rehberi + paneli rehberle açar' })
    await $.command.register({ name: 'oneriler', description: 'Alışkanlıktan çıkan öneriler + sayaçlar (sıfır token)' })
    await $.command.register({ name: 'tempo', description: 'Tempo/FREN kuralını açar-kapar (statusline, öneri, kovan, cache-tax)' })
    await $.command.register({ name: 'denetim', description: 'Haftalık/aylık denetim: araç/ürün dengesi, ders tekrarı, bakım yükü (sıfır token)' })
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
    // Denetim kit durumunu (drift) kullanır; sessiz, hata panele taşınmaz.
    void auditOnStart($, await activeList($, optionEntries)).catch(() => null)
    void checkSetup($, await activeList($, optionEntries)).catch(() => null)
    void refresh($, await activeList($, optionEntries)).then(async () => {
      loaded = await loadedCommands($, loaded)
      if (isFirstToday) await pickToday($)
    })
    // kitCheck too: install.ps1 run in the user's own terminal would otherwise leave a stale kit warning.
    $.clock.every(REFRESH_MS, async () => void refresh($, await activeList($, optionEntries)).then(async () => {
      await syncTempo($)
      loaded = await loadedCommands($, loaded)
      await kitCheck($)
    }))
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

  // install.ps1 run by a tool (Sync, Pull, reinstall) changes what the kit card reports: measure again at once.
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    if ((e.tool === 'Bash' || e.tool === 'PowerShell') && /install\.ps1/i.test(e.command)) void kitCheck($)
    return result
  }).catch(($, e, next) => next(e))

  // Mechanical safety net for sessions that end without /devir.
  on('session.compact', async ($, e, next) => {
    if (!e.agentId) await saveAutoBlock($, 'compact', recentPrompts)
    // Compaction rebuilds the system prompt: reload so a DEVIR written mid-session reaches it.
    if (!e.agentId) memoryReady = $.session.cwd().then(cwd => loadMemory($, cwd)).catch(() => null)
    if (!e.agentId && e.trigger === 'auto') await trackHabit($, h => ({ ...h, autoCompacts: h.autoCompacts + 1 }))
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.end', async ($, e, next) => {
    await saveAutoBlock($, 'son', recentPrompts)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (!e.agentId) await trackTurn($).catch(() => undefined)
    // A step may have been done this turn (git init, CLAUDE.md, /kur): tick it off.
    if (!e.agentId && (await read($, setupSteps))) await checkSetup($, await activeList($, optionEntries)).catch(() => undefined)
    if (e.agentId || e.isAborted || !lastPrompt.trim()) return result
    const here = projectForCwd(await $.session.cwd(), await activeList($, optionEntries))
    if (!here) return result
    const existing = (await $.store.get(noteKey(here.id))) as Note | undefined
    if (existing?.kind === 'devir' && existing.at > (await $.clock.now()) - DEVIR_FRESH_MS) return result
    await saveNote($, here.id, { text: autoNoteText(lastPrompt, e.answer), at: await $.clock.now(), kind: 'auto' })
    return result
  })

  // Snapshot taken once per session so the system prompt stays cache-stable.
  // Repo memory (docs/DEVIR + KARARLAR + KANONIK) wins; the store note is the fallback.
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    const memory = await memoryReady
    if (memory) {
      return { ...composed, sections: [...composed.sections, { id: 'armada-memory', text: memory, scope: 'session' as const }] }
    }
    if (!startNote) return composed
    const text = `Bu projede önceki oturumdan kalan not (${startNote.kind}): ${startNote.text}`
    return { ...composed, sections: [...composed.sections, { id: 'armada-note', text, scope: 'session' as const }] }
  })

  // /hub toggles: closes the pane when it is up, otherwise opens it with the text summary.
  on('command.run', { command: 'hub' }, async $ => {
    if ((await $.ui.panes()).some(p => p.id === PANE && p.isPlaced)) {
      await $.ui.close({ id: PANE })
      return { text: HUB_CLOSED }
    }
    const list = await activeList($, optionEntries)
    await refresh($, list)
    void openPane($)
    void kitCheck($)
    const now = await $.clock.now()
    const qs = await read($, quotas)
    const rows = await read($, projects)
    const qLines = qs.map(q =>
      q.missing
        ? `- **${q.provider}**: ${q.missing}`
        : `- **${q.provider}**: ${q.windows.map(w => `${w.label} %${Math.round(w.percentUsed)} (${untilTime(w.resetsAt, now)})`).join(' · ')}`,
    )
    const pLines = list.length === 0 ? [`- ${NO_PROJECTS}`] : rows.map(r =>
      r.error
        ? `- **${r.name}**: hata — ${r.error}`
        : `- **${r.name}** \`${r.branch}\` ↑${r.ahead}↓${r.behind}, ${r.dirty} değişik — son commit ${relTime(r.lastCommitAt, now)}: ${clip(r.lastCommitSubject, 70)}${r.note ? `\n  - nerede: ${r.note.text}` : ''}`,
    )
    return { text: ['### AI kotaları', ...qLines, '', '### Projeler', ...pLines].join('\n') }
  })

  on('command.run', { command: 'devir' }, async $ => {
    const cwd = await $.session.cwd()
    const here = projectForCwd(cwd, await activeList($, optionEntries))
    // Slash commands and their output are not work; a session of only those has nothing to hand over.
    const msgs = substantiveMessages(await $.session.messages()).slice(-DEVIR_MESSAGES)
    if (!msgs.some(m => m.role === 'user')) {
      return { text: 'Devir yazılmadı: bu oturumda iş konuşulmadı (yalnız komutlar). İş bitince tekrar `/devir`.' }
    }
    const transcript = redact(msgs.map(m => `${m.role}: ${clip(m.text, MESSAGE_CHARS)}`).join('\n'))
    const doc: DevirResult = await writeDevir($, cwd, transcript).catch(err => ({ ok: false as const, reason: clip(String(err), 120) }))
    if (doc.ok) {
      recentPrompts = []
      if (here) await saveNote($, here.id, { text: noteFromDevir(doc.summary), at: await $.clock.now(), kind: 'devir' })
      return { text: `**${here?.name ?? 'Proje'}** → \`${doc.path}\` güncellendi (yazan: haiku, git bilgisi araçtan):\n\n${doc.summary}` }
    }
    if (doc.isEmpty || !here) return { text: `Devir yazılmadı: ${doc.reason}.` }
    // Repo has no memory files yet: keep the short card note so /devir still helps.
    // Since 2.1.327 a usage limit throws instead of waiting: same answer as an unanswered call.
    const res = await $.model.complete({
      model: 'haiku',
      system: 'Türkçe yaz. En fazla 3 kısa madde: ne yapıldı, nerede kalındı, sıradaki adım. Başlık yok.',
      prompt: transcript,
    }).catch(() => null)
    if (!res?.isAnswered) return { text: 'Özet alınamadı; not değişmedi.' }
    await saveNote($, here.id, { text: clip(res.text, NOTE_CHARS), at: await $.clock.now(), kind: 'devir' })
    return { text: `**${here.name}** devir notu panele kaydedildi (${doc.reason}):\n\n${res.text}` }
  })

  on('command.run', { command: 'kontrol' }, async ($, e) => {
    const root = await repoRoot($, await $.session.cwd())
    if (!root) return { text: 'Kontrol yapılmadı: bu klasör bir git deposu değil.' }
    const { flags, rejected } = parseKontrolArgs(e.args)
    const [res, hasMemory] = await Promise.all([runHafiza($, ['kontrol', root, ...flags]), memoryRoot($, root)])
    if (!res.ok) return { text: `Kontrol çalışmadı: ${res.reason}.` }
    const notes = [
      rejected.length ? `Yok sayılan argüman: ${rejected.join(' ')} (geçerli: -Strict, -Kapi).` : '',
      res.exitCode !== 0 ? `Çıkış kodu ${res.exitCode} (engelleyici ihlal var).` : '',
      hasMemory ? 'Uyarıları düzeltmek için: `/temizlik`.' : 'Bu repoda hafıza kurulu değil: `/kur <projenin yönü>`.',
    ].filter(Boolean)
    return { text: ['```text', res.out || '(çıktı yok)', '```', ...notes].join('\n') }
  })

  on('command.run', { command: 'kur' }, async ($, e) => {
    const yon = parseYon(e.args)
    if (!yon) return { text: 'Kullanım: `/kur <projenin yönü, tek cümle>`. Örnek: `/kur Mobil bulmaca oyunu, ilk sürüm Aralık`.' }
    const root = await repoRoot($, await $.session.cwd())
    if (!root) return { text: 'Kurulmadı: bu klasör bir git deposu değil.' }
    const res = await runHafiza($, ['kur', root, '-Yon', yon])
    if (!res.ok) return { text: `Kurulmadı: ${res.reason}.` }
    const tail = res.exitCode === 0
      ? 'Var olan dosyalara dokunulmadı. Sıradaki: `/kontrol`, oturum sonunda `/devir`.'
      : `Çıkış kodu ${res.exitCode}: çıktıyı kontrol et.`
    await checkSetup($, await activeList($, optionEntries)).catch(() => undefined)
    return { text: ['```text', res.out || '(çıktı yok)', '```', tail].join('\n') }
  })

  on('command.run', { command: 'armada' }, async $ => {
    loaded = await loadedCommands($, loaded)
    void openPane($)
    await setSection($, 'help', () => true)
    return { text: helpText(helpItems(loaded)) }
  })

  on('command.run', { command: 'tempo' }, async $ => ({
    text: (await toggleTempo($))
      ? 'Tempo **kapalı**: statusline `tempo:kapalı`, FREN önerisi/uyarısı yok (5h %80 kuralı kalır). Açmak için yine `/tempo`.'
      : 'Tempo **açık**: FREN kuralı yeniden geçerli.',
  }))

  on('command.run', { command: 'oneriler' }, async $ => ({ text: suggestionsText(await ruleInput($), await loadSnoozes($)) }))

  on('command.run', { command: 'denetim' }, async $ => {
    const fresh = await runDenetim($, await activeList($, optionEntries), await read($, kitStatus), true).catch(() => null)
    if (fresh) await update($, denetim, () => fresh)
    const view = fresh ?? (await read($, denetim))
    return { text: view ? denetimText(view, await configDir($)) : 'Denetim raporu henüz yok (yapılandırma klasörü bulunamadı).' }
  })

  on('ui.close', async ($, e, next) => {
    const result = await next(e)
    if (e.id !== PANE) return result
    await update($, hubOpen, () => false)
    return result
  }).catch(($, e, next) => next(e))

  // Band: the setup steps and context warning on their own rows; the ⌂ hub pill sits right in the shared
  // prompt row (bar.ts). 💡 marks a waiting suggestion (it lives in the pane).
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const below = await next(e)
    if (e.props.hasSurvey) return below
    const el = $.ui.resolve(e)
    const { Box, Button, Text } = el
    const [isUp, s, isHigh, steps, isTempoOffNow] = await Promise.all([read($, hubOpen), read($, suggestion), read($, contextHigh), read($, setupSteps), read($, tempoOff)])
    const mark = s && !isUp ? ' 💡' : ''
    const setup = steps ? (
      <Box key="armada-setup" flexDirection="column">
        <Box key="setup-head" gap={1}>
          <Text bold color="claude">{FIRST_STEPS_TITLE}</Text>
          <Button key="setup-hide" plain label="Gizle" onPress={() => void hideSetup($)} />
        </Box>
        {steps.map((st, i) => <Text key={st.key} dimColor={st.isDone}>{`${st.isDone ? '✓' : '○'} ${i + 1}. ${st.text}`}</Text>)}
        <Text key="setup-foot" dimColor>{FIRST_STEPS_FOOTER}</Text>
      </Box>
    ) : null
    const hub = (
      <Box key="hub" gap={1}>
        <Button key="tempo-toggle" plain label={isTempoOffNow ? 'tempo kapalı' : 'tempo açık'} onPress={() => void toggleTempo($)} />
        <Button key="hub-toggle" label={isUp ? '⌂ hub ×' : `⌂ hub${mark}`} variant={isUp ? 'primary' : undefined} onPress={() => toggleHub($)} />
      </Box>
    )
    return <Box flexDirection="column">{isHigh ? contextHighRow(el) : null}{setup}{withBar(below, hub, 'right')}</Box>
  })


  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const el = $.ui.resolve(e)
    const { Box, Text, Button } = el
    // A dialog or search has the keys: show only the title line, nothing pressable under it.
    if (e.props.isPromptCovered) {
      return (
        <Box paddingX={1} gap={1}>
          <Text bold color="inverseText" backgroundColor="claude">{' ◆ ARMADA OF CLAUDE '}</Text>
          {versionChip(el, await read($, kitStatus))}
        </Box>
      )
    }
    // shortcut: the mobile surface has no Input, so no add form there; upgrade when it gets one.
    const Input = 'Input' in el ? el.Input : null
    const total = await read($, projectTotal)
    const isAdding = await read($, projectAddOpen)
    const addError = await read($, projectError)
    const now = await $.clock.now()
    const qs = await read($, quotas)
    const rows = await read($, projects)
    const at = await read($, refreshedAt)
    const sections = new Set(await read($, openSections))
    const isOpen = (id: string) => sections.has(id)
    const flip = (id: string) => () => void setSection($, id, was => !was)
    const opened = new Set(await read($, openProjects))
    const toggle = (id: string) => () =>
      void update($, openProjects, ids => (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]))
    const kit = await read($, kitStatus)
    const spent = await read($, dailyUsage)
    const history = await read($, usageHistory)
    const usageOpen = new Set(await read($, openUsage))
    const toggleUsage = (id: string) => () =>
      void update($, openUsage, ids => (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]))
    const dayTotal = spent ? dailyTotal(spent.providers) : 0
    const barWidth = Math.max(BAR_MIN, Math.min(BAR_MAX, (e.props.bodyColumns || 0) - BAR_RESERVED))
    const isGraphic = e.surface !== 'terminal'
    const dirtyCount = rows.filter(r => r.dirty > 0).length
    const fill = (text: string) => void $.prompt.fill({ text, mode: 'replace' })
    const s = await read($, suggestion)
    const audit = await read($, denetim)
    const isAuditOpen = isOpen('denetim')
    const config = audit && isAuditOpen ? await configDir($) : ''
    const auditPaths = audit && config ? [reportPath(config, audit.week.span.key), reportPath(config, audit.month.span.key)] : []
    const auditMetrics = audit && isAuditOpen ? sessionMetricsLine(await loadHabits($, now), now) : null
    const model = await $.session.model().catch(() => '')
    const quotaSummary = compactParts(qs, now).map(p => p.text).join('')
    return (
      <Box flexDirection="column" gap={1} paddingX={1}>
        <Box justifyContent="space-between">
          <Box gap={1}>
            <Text bold color="inverseText" backgroundColor="claude">{' ◆ ARMADA OF CLAUDE '}</Text>
            {versionChip(el, kit)}
          </Box>
          <Box gap={1}>
            <Text dimColor>{at ? `güncellendi ${relTime(at, now)}` : 'yükleniyor…'}</Text>
            <Button key="refresh" hotkey="r" label="↻ Yenile" onPress={() => refreshActive($, optionEntries)} />
            <Button key="kit-update" label="⬆ Kiti güncelle" onPress={() => void updateKit($)} />
            <Button key="help" label="? Komutlar" variant={isOpen('help') ? 'primary' : undefined} onPress={flip('help')} />
          </Box>
        </Box>
        {badgeStrip(el, badgeItems(qs, now, model, await read($, tempoOff)))}
        {suggestionRow(el, s, {
          apply: () => { if (s) void settle($, s, 'uygula') },
          skip: () => { if (s) void settle($, s, 'gec') },
        })}
        {kitBlock(el, kit, isOpen('kit'), flip('kit'), () => void syncKit($))}
        {skillsBlock(el, await read($, skills), isOpen('skills'), flip('skills'))}
        {section(el, 'quotas', 'AI KOTALARI', quotaSummary, isOpen('quotas'), flip('quotas'),
          qs.length === 0
            ? [calm(el, 'quotas-loading', 'kotalar okunuyor…', '↻ ile elle oku')]
            : qs.map(q =>
                quotaBlock(el, q, now, barWidth, isGraphic, LIVE_QUOTAS.has(q.provider) ? () => void refreshQuota($, q.provider) : undefined),
              ))}
        {section(el, 'usage', 'GÜNLÜK HARCAMA', spent ? `bugün ${fmtTokens(dayTotal)} token` : '', isOpen('usage'), flip('usage'),
          spent
            ? [...spent.providers.map(p => usageBlock(el, p, dayTotal, now, usageOpen.has(p.provider), toggleUsage(p.provider))), ...(history ? [trendRow(el, history.days, isGraphic)] : [])]
            : [at ? calm(el, 'usage-missing', 'kullanım okunamadı (node gerekli)') : calm(el, 'usage-loading', 'harcama okunuyor…')])}
        {section(el, 'projects', 'PROJELER', rows.length ? `${rows.length} proje · ${dirtyCount} değişiklikli` : '', isOpen('projects'), flip('projects'), [
          ...(rows.length > 0
            ? rows.map(r => projectCard(el, r, now, isGraphic, opened.has(r.id), toggle(r.id), () => void removeProject($, optionEntries, r.id, r.name)))
            : total === 0
              ? [<Text key="projects-none" dimColor>{NO_PROJECTS}</Text>]
              : [calm(el, 'projects-loading', 'projeler okunuyor…')]),
          !Input
            ? null
            : isAdding
            ? (
                <Box key="proj-add-form" gap={1}>
                  <Input key="proj-add-input" placeholder="Ad=Yol  (ör. Oyun=D:/oyun)" autoFocus submitLabel="ekle" onSubmit={(text: string) => void addProject($, optionEntries, text)} />
                  <Button key="proj-add-cancel" plain label="× Vazgeç" onPress={() => void closeAdd($)} />
                </Box>
              )
            : <Button key="proj-add" plain label="+ Proje ekle" onPress={() => void update($, projectAddOpen, () => true)} />,
          addError ? <Text key="proj-add-error" color="error">{addError}</Text> : null,
        ])}
        {denetimBlock(el, audit, isAuditOpen, auditPaths, flip('denetim'), auditMetrics)}
        {helpBlock(el, helpItems(loaded), fill, isOpen('help'), flip('help'))}
      </Box>
    )
  })
}
