// AUDIT IO: gathers the report inputs and writes <config>/armada/audit/<period>.md. Quiet; never disturbs the session.
import type { AuditReport, KitStatus, LessonRow, Share, Span, Upkeep } from '../types'
import {
  balanceOf, classify, idleRules, isClosed, lessonStats, localDay, monthSpan, parseCheckSummary, parseLessonEntries,
  parseDonts, pendingSpans, renderReport, summaryLine, weekSpan,
} from './audit'
import { configDir, joinPath, readText, run, runMemory } from './io'
import type { Api } from './io'
import { normalizePath, parseDailyUsage } from './lib'
import type { Project } from './lib'

export type AuditView = { week: AuditReport; month: AuditReport }

const LAST_KEY = 'audit:last'
const VIEW_KEY = 'audit:view'
const finalKey = (key: string) => `audit:final:${key}`
const REPORT_DIR = 'armada/audit'
const USAGE_SCRIPT = 'scripts/daily-usage.mjs'
const USAGE_TIMEOUT_MS = 120_000
const GIT_TIMEOUT_MS = 10_000
const ARCHIVE = '_archive'
const DOCS_LESSONS = 'docs/LESSONS.md'
const MEMORY_DOCS = ['HANDOFF.md', 'DECISIONS.md']

type Roots = { tools: Project[]; products: Project[]; repos: string[] }
type Upkeep0 = Omit<Upkeep, 'archiveNew'>

// Helpers that take $ must be `function` declarations: past an import, validate follows only those.
function git($: Api, root: string, args: string[]) {
  return run($, ['git', '-C', root, ...args], GIT_TIMEOUT_MS)
}
const lines = (out: string) => out.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
const baseOf = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path
const parentOf = (path: string) => path.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '')

/** Tool roots: the kit folder (its parent too when it is named 'kit') and the Claude config folder; every other project is a product. */
async function rootsOf($: Api, list: readonly Project[], config: string): Promise<Roots> {
  const raw = config ? await readText($, joinPath(config, 'armada-kit.json')) : null
  let kitPath = ''
  try { kitPath = raw ? String((JSON.parse(raw) as { kitPath?: unknown }).kitPath ?? '') : '' } catch { kitPath = '' }
  const toolPaths = [kitPath, baseOf(kitPath).toLowerCase() === 'kit' ? parentOf(kitPath) : '', config].filter(Boolean)
  const tools = toolPaths.map(root => ({ id: root, name: baseOf(root), root }))
  const products = list.filter(p => classify(p.root, tools, []) !== 'tool')
  const tops = await Promise.all(list.map(async p => {
    const res = await git($, p.root, ['rev-parse', '--show-toplevel'])
    return res.ok && res.out ? res.out : ''
  }))
  const repos = [...new Map(tops.filter(Boolean).map(t => [normalizePath(t), t])).values()]
  return { tools, products, repos }
}

async function usageBalance($: Api, span: Span, roots: Roots) {
  const dir = $.plugin.root.replace(/[\\/]\.claude-plugin[\\/]?$/, '')
  const res = await run($, ['node', joinPath(dir, USAGE_SCRIPT), '--range', span.from, span.to], USAGE_TIMEOUT_MS)
  const parsed = res.ok ? parseDailyUsage(res.out) : null
  const sessions = parsed ? parsed.providers.flatMap(p => p.sessions) : []
  return balanceOf(sessions, roots.tools, roots.products)
}

const sinceArgs = (span: Span) => [`--since=${span.from} 00:00`, `--until=${span.to} 23:59:59`]

async function commitCounts($: Api, span: Span, roots: Roots) {
  const counts = await Promise.all(roots.repos.map(async repo => {
    const res = await git($, repo, ['log', ...sinceArgs(span), '--format=%h'])
    return { k: classify(repo, roots.tools, roots.products), n: res.ok ? lines(res.out).length : 0 }
  }))
  return counts.reduce((acc, c) => ({ ...acc, [c.k]: acc[c.k] + c.n }), { tool: 0, product: 0, other: 0 })
}

async function lessonRows($: Api, list: readonly Project[], span: Span): Promise<LessonRow[]> {
  const rows = await Promise.all(list.map(async p => {
    const [doc, claudeMd] = await Promise.all([readText($, joinPath(p.root, DOCS_LESSONS)), readText($, joinPath(p.root, 'CLAUDE.md'))])
    const entries = doc ? parseLessonEntries(doc) : []
    const rules = claudeMd ? parseDonts(claudeMd) : []
    if (!entries.length && !rules.length) return null
    const idle = idleRules(rules, entries.map(e => e.text))
    return { name: p.name, ...lessonStats(entries, span), rules: rules.length, idle }
  }))
  return rows.filter((r): r is LessonRow => r !== null)
}

async function hasMemory($: Api, repo: string): Promise<boolean> {
  try {
    const names = new Set((await $.fs.list(joinPath(repo, 'docs'))).map(f => f.name))
    return MEMORY_DOCS.some(n => names.has(n))
  } catch {
    return false
  }
}

async function archiveCount($: Api, repo: string): Promise<number> {
  try {
    return (await $.fs.list(joinPath(repo, ARCHIVE))).length
  } catch {
    return 0
  }
}

/** Upkeep state that does not depend on the period: memory check, kit drift, archive total. Measured once. */
async function upkeepNow($: Api, repos: readonly string[], kit: KitStatus | null): Promise<Upkeep0> {
  const memoryRepos = (await Promise.all(repos.map(async r => ((await hasMemory($, r)) ? r : '')))).filter(Boolean)
  let check = { warnings: 0, info: 0, checked: 0 }
  // One after another: each repo is a pwsh process, and dozens must not start at once.
  for (const repo of memoryRepos) {
    const res = await runMemory($, ['check', repo])
    const sum = res.ok ? parseCheckSummary(res.out) : null
    if (sum) check = { warnings: check.warnings + sum.warnings, info: check.info + sum.info, checked: check.checked + 1 }
  }
  const totals = await Promise.all(repos.map(r => archiveCount($, r)))
  return { ...check, drift: kit?.drift ?? null, review: kit?.review ?? null, archiveTotal: totals.reduce((a, b) => a + b, 0) }
}

/** Folders added under _archive/ in the period (from git history; contents are not read). */
async function archiveNew($: Api, repos: readonly string[], span: Span): Promise<number> {
  const counts = await Promise.all(repos.map(async repo => {
    const res = await git($, repo, ['log', '--diff-filter=A', '--name-only', '--format=', ...sinceArgs(span), '--', ARCHIVE])
    return res.ok ? new Set(lines(res.out).map(l => l.split('/').slice(0, 2).join('/'))).size : 0
  }))
  return counts.reduce((a, b) => a + b, 0)
}

type Ctx = { list: readonly Project[]; roots: Roots; upkeep: Upkeep0; now: number }

async function buildReport($: Api, span: Span, ctx: Ctx): Promise<AuditReport> {
  const [usage, commits, lessons, fresh] = await Promise.all([
    usageBalance($, span, ctx.roots), commitCounts($, span, ctx.roots), lessonRows($, ctx.list, span), archiveNew($, ctx.roots.repos, span),
  ])
  const share = (k: 'tool' | 'product' | 'other'): Share => ({ ...usage[k], commits: commits[k] })
  return {
    span, at: ctx.now, isFinal: isClosed(span, ctx.now),
    tool: share('tool'), product: share('product'), other: share('other'),
    lessons, upkeep: { ...ctx.upkeep, archiveNew: fresh },
  }
}

export const reportPath = (config: string, key: string) => joinPath(config, `${REPORT_DIR}/${key}.md`)

const parseView = (raw: unknown): AuditView | null => {
  const v = raw as Partial<AuditView> | null | undefined
  return v && typeof v === 'object' && v.week?.span && v.month?.span ? (v as AuditView) : null
}

/** The last saved report (at once, no scan); register writes it to the panel atom. */
export async function loadAuditView($: Api): Promise<AuditView | null> {
  return parseView(await $.store.get(VIEW_KEY))
}

/**
 * Produces and writes the pending periods. `force` renews the current week+month in any case (/audit).
 * `readKit` (may be a PowerShell scan) is called only when there is a period to produce.
 * The returned view is shown in the panel; null when nothing was produced.
 */
export async function runAudit($: Api, list: readonly Project[], readKit: () => Promise<KitStatus | null>, force = false): Promise<AuditView | null> {
  const now = await $.clock.now()
  const config = await configDir($)
  if (!config) return null
  const last = force ? null : (((await $.store.get(LAST_KEY)) as string | undefined) ?? null)
  const candidates = pendingSpans(now, last, new Set())
  const finals = await Promise.all(candidates.map(async s => ((await $.store.get(finalKey(s.key))) === true ? s.key : '')))
  const spans = pendingSpans(now, last, new Set(finals.filter(Boolean)))
  if (!spans.length) return null
  const roots = await rootsOf($, list, config)
  const ctx: Ctx = { list, roots, upkeep: await upkeepNow($, roots.repos, await readKit()), now }
  const reports: AuditReport[] = []
  for (const span of spans) {
    const r = await buildReport($, span, ctx)
    await $.fs.write(reportPath(config, span.key), renderReport(r))
    if (r.isFinal) await $.store.set(finalKey(span.key), true)
    reports.push(r)
  }
  await $.store.set(LAST_KEY, localDay(now))
  const week = reports.find(r => r.span.key === weekSpan(now).key)
  const month = reports.find(r => r.span.key === monthSpan(now).key)
  if (!week || !month) return null
  const view = { week, month }
  await $.store.set(VIEW_KEY, view)
  return view
}

/** The /audit answer: two summary lines, the weekly report and the file paths. */
export const auditText = (view: AuditView, config: string): string => [
  summaryLine(view.week),
  summaryLine(view.month),
  '',
  renderReport(view.week),
  `Reports: ${reportPath(config, view.week.span.key)} · ${reportPath(config, view.month.span.key)}`,
].join('\n')
