// Today's token use per session: Claude Code transcripts and Codex rollouts.
// Run by the armada mod on refresh; prints one JSON object (see parseDailyUsage in hooks/lib.ts).
// Usage: node daily-usage.mjs [YYYY-MM-DD]   (default: today, local time)
//        node daily-usage.mjs --range FROM TO   (inclusive; used by the denetim report)
//        node daily-usage.mjs --days N          (token total per day, last N days; the hub sparkline)
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const TITLE_MAX = 60

export const localDate = ms => {
  const d = new Date(ms)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** A day string or an inclusive {from, to} range, as {from, to}. */
const spanOf = day => (typeof day === 'string' ? { from: day, to: day } : day)

const inSpan = (date, span) => date >= span.from && date <= span.to

const isOn = (iso, day) => typeof iso === 'string' && inSpan(localDate(Date.parse(iso)), spanOf(day))

const safeJson = line => {
  try { return JSON.parse(line) } catch { return null }
}

const emptySession = (id, project) => ({
  id, title: '', project, model: '', input: 0, cacheWrite: 0, cacheRead: 0, output: 0, total: 0, lastAt: 0,
})

const clip = text => (text.length > TITLE_MAX ? `${text.slice(0, TITLE_MAX - 1)}…` : text)

/**
 * One Claude transcript (main or subagent) into `session`. An assistant message spans
 * several lines that repeat the same usage, so each message id counts once (`seen`).
 */
export function addClaudeTranscript(text, day, session, seen) {
  let s = session
  for (const line of text.split('\n')) {
    if (line.includes('"custom-title"') || line.includes('"ai-title"')) {
      const t = safeJson(line)
      const title = t?.customTitle ?? t?.aiTitle
      if (typeof title === 'string' && title) s = { ...s, title: clip(title) }
      continue
    }
    if (!line.includes('"usage"')) continue
    const r = safeJson(line)
    const u = r?.message?.usage
    if (r?.type !== 'assistant' || !u || !isOn(r.timestamp, day)) continue
    const key = r.message.id ?? r.requestId ?? r.uuid
    if (seen.has(key)) continue
    seen.add(key)
    const input = u.input_tokens ?? 0
    const cacheWrite = u.cache_creation_input_tokens ?? 0
    const cacheRead = u.cache_read_input_tokens ?? 0
    const output = u.output_tokens ?? 0
    const at = Date.parse(r.timestamp)
    s = {
      ...s,
      model: at >= s.lastAt && r.message.model && r.message.model !== '<synthetic>' ? r.message.model : s.model,
      input: s.input + input,
      cacheWrite: s.cacheWrite + cacheWrite,
      cacheRead: s.cacheRead + cacheRead,
      output: s.output + output,
      total: s.total + input + cacheWrite + cacheRead + output,
      lastAt: Math.max(s.lastAt, at),
    }
  }
  return s
}

/** First line of a Codex user prompt; injected context (`<environment_context>`, AGENTS.md) is skipped. */
function userText(p) {
  const texts = p.type === 'user_message' ? [p.message]
    : p.type === 'message' && p.role === 'user' && Array.isArray(p.content) ? p.content.map(c => c?.text)
      : []
  const text = texts.find(t => typeof t === 'string' && t.trim() && !t.trim().startsWith('<') && !t.trim().startsWith('# AGENTS.md'))
  return text ? clip(text.trim().split('\n')[0]) : ''
}

/**
 * One Codex rollout. token_count events carry running totals; today's use is the last
 * total today minus the last total before today (a session can span midnight).
 */
export function codexSession(text, day, id) {
  const span = spanOf(day)
  let cwd = ''
  let before = null
  let last = null
  let lastAt = 0
  let project = ''
  let model = ''
  let title = ''
  for (const line of text.split('\n')) {
    const r = safeJson(line)
    const p = r?.payload
    if (!p) continue
    if (r.type === 'session_meta' && typeof p.cwd === 'string') {
      cwd = p.cwd
      project = basename(p.cwd.replace(/\\/g, '/'))
    }
    if (r.type === 'turn_context' && typeof p.model === 'string') model = p.model
    if (!title) title = userText(p)
    const total = p.type === 'token_count' ? p.info?.total_token_usage : null
    if (!total) continue
    const at = Date.parse(r.timestamp)
    const date = localDate(at)
    if (date < span.from) before = total
    else if (date <= span.to) { last = total; lastAt = at }
  }
  if (!last) return null
  const diff = k => (last[k] ?? 0) - (before?.[k] ?? 0)
  const cached = diff('cached_input_tokens')
  return {
    ...emptySession(id, project),
    title, model,
    input: diff('input_tokens') - cached,
    cacheWrite: diff('cache_write_input_tokens'),
    cacheRead: cached,
    output: diff('output_tokens'),
    total: diff('total_tokens'),
    lastAt,
    cwd,
  }
}

const list = dir => {
  try { return readdirSync(dir, { withFileTypes: true }) } catch { return [] }
}

const touchedOn = (path, day) => {
  try { return localDate(statSync(path).mtimeMs) >= spanOf(day).from } catch { return false }
}

/** Per session: its transcript files (main first, then subagents) and those touched since the span began. */
function claudeFiles(root, day) {
  const out = []
  for (const proj of list(root).filter(d => d.isDirectory())) {
    const dir = join(root, proj.name)
    for (const f of list(dir).filter(e => e.isFile() && e.name.endsWith('.jsonl'))) {
      const id = f.name.slice(0, -'.jsonl'.length)
      const files = [join(dir, f.name), ...list(join(dir, id, 'subagents'))
        .filter(e => e.isFile() && e.name.endsWith('.jsonl'))
        .map(e => join(dir, id, 'subagents', e.name))]
      const fresh = files.filter(p => touchedOn(p, day))
      if (fresh.length) out.push({ slug: proj.name, id, files, fresh })
    }
  }
  return out
}

function claudeProvider(root, day) {
  const sessions = []
  for (const { slug, id, files, fresh } of claudeFiles(root, day)) {
    const seen = new Set()
    let s = emptySession(id, '')
    for (const p of fresh) s = addClaudeTranscript(readFileSync(p, 'utf8'), day, s, seen)
    if (s.total > 0) sessions.push({ ...s, ...projectOf(slug, readFileSync(files[0], 'utf8')) })
  }
  return { provider: 'Claude', sessions, missing: null }
}

/** The transcript's cwd and its folder name; the slug's last segment when no line names one. */
function projectOf(slug, text) {
  const m = text.match(/"cwd":"((?:[^"\\]|\\.)*)"/)
  const cwd = m ? safeJson(`"${m[1]}"`) : null
  return typeof cwd === 'string' && cwd
    ? { project: basename(cwd.replace(/\\/g, '/')), cwd }
    : { project: slug.split('-').filter(Boolean).pop() ?? slug, cwd: '' }
}

const DAY_MS = 86_400_000
const DEFAULT_DAYS = 14
const MAX_DAYS = 31

/** Codex keeps rollouts in YYYY/MM/DD folders; a session can start the day before the range. */
const codexDirs = (root, span) => {
  const dirs = []
  for (let t = Date.parse(`${span.from}T12:00:00`) - DAY_MS; localDate(t) <= span.to; t += DAY_MS) {
    dirs.push(join(root, ...localDate(t).split('-')))
  }
  return dirs
}

/** Rollout files that may hold use in the span, with the session id from the file name. */
const codexRollouts = (root, day) => codexDirs(root, spanOf(day)).flatMap(dir => list(dir)
  .filter(e => e.isFile() && e.name.startsWith('rollout-') && e.name.endsWith('.jsonl'))
  .filter(e => touchedOn(join(dir, e.name), day))
  .map(e => ({ path: join(dir, e.name), id: e.name.slice(-'.jsonl'.length - 36, -'.jsonl'.length) })))

function codexProvider(root, day) {
  const sessions = codexRollouts(root, day)
    .map(r => codexSession(readFileSync(r.path, 'utf8'), day, r.id))
    .filter(s => s && s.total > 0)
  return { provider: 'Codex', sessions, missing: list(root).length ? null : 'oturum klasörü yok' }
}

export function collect(day, { claudeRoot, codexRoot }) {
  return {
    date: typeof day === 'string' ? day : `${day.from}..${day.to}`,
    providers: [
      claudeProvider(claudeRoot, day),
      codexProvider(codexRoot, day),
      { provider: 'Antigravity', sessions: [], missing: 'yerel kullanım kaydı yok' },
    ],
  }
}

/** Adds each assistant message's tokens to `totals` (Map of local date to tokens); counting as addClaudeTranscript. */
export function addClaudeDays(text, seen, totals) {
  for (const line of text.split('\n')) {
    if (!line.includes('"usage"')) continue
    const r = safeJson(line)
    const u = r?.message?.usage
    if (r?.type !== 'assistant' || !u || typeof r.timestamp !== 'string') continue
    const key = r.message.id ?? r.requestId ?? r.uuid
    if (seen.has(key)) continue
    seen.add(key)
    const date = localDate(Date.parse(r.timestamp))
    const n = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0)
    totals.set(date, (totals.get(date) ?? 0) + n)
  }
}

/** Codex running totals: a day's use is its last total minus the last total of the day before it in the file. */
export function addCodexDays(text, totals) {
  const lastOn = new Map()
  for (const line of text.split('\n')) {
    const r = safeJson(line)
    const t = r?.payload?.type === 'token_count' ? r.payload.info?.total_token_usage?.total_tokens : null
    if (typeof t === 'number') lastOn.set(localDate(Date.parse(r.timestamp)), t)
  }
  let prev = 0
  for (const [date, t] of [...lastOn].sort(([a], [b]) => (a < b ? -1 : 1))) {
    totals.set(date, (totals.get(date) ?? 0) + t - prev)
    prev = t
  }
}

/** The last `count` local dates ending today, oldest first. */
export const lastDays = (now, count) => {
  const noon = new Date(now).setHours(12, 0, 0, 0) // noon keeps a DST shift from skipping a date
  return Array.from({ length: count }, (_, i) => localDate(noon - (count - 1 - i) * DAY_MS))
}

/** Token total per day for the last `count` days (zero-filled), read in one pass over the same sources as collect(). */
export function dailySeries(count, now, { claudeRoot, codexRoot }) {
  const dates = lastDays(now, count)
  const span = { from: dates[0], to: dates[dates.length - 1] }
  const totals = new Map()
  for (const { fresh } of claudeFiles(claudeRoot, span)) {
    const seen = new Set()
    for (const p of fresh) addClaudeDays(readFileSync(p, 'utf8'), seen, totals)
  }
  for (const r of codexRollouts(codexRoot, span)) addCodexDays(readFileSync(r.path, 'utf8'), totals)
  return { days: dates.map(date => ({ date, total: totals.get(date) ?? 0 })) }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [arg, from, to] = process.argv.slice(2)
  const day = arg === '--range' && from && to ? { from, to } : arg ?? localDate(Date.now())
  const roots = {
    claudeRoot: join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects'),
    codexRoot: join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'sessions'),
  }
  const days = arg === '--days' ? Math.min(MAX_DAYS, Math.max(1, Number(from) || DEFAULT_DAYS)) : 0
  process.stdout.write(JSON.stringify(days ? dailySeries(days, Date.now(), roots) : collect(day, roots)))
}
