// DENETİM IO: rapor girdilerini toplar, <config>/armada/denetim/<dönem>.md olarak yazar. Sessiz; oturumu bozmaz.
import type { DenetimReport, KitStatus, LessonRow, Share, Span, Upkeep } from '../types'
import {
  balanceOf, classify, idleRules, isClosed, lessonStats, localDay, monthSpan, parseKontrolSummary, parseLessonEntries,
  parseYapma, pendingSpans, renderReport, summaryLine, weekSpan,
} from './denetim'
import { configDir, joinPath, readText, run, runHafiza } from './io'
import type { Api } from './io'
import { normalizePath, parseDailyUsage } from './lib'
import type { Project } from './lib'

export type DenetimView = { week: DenetimReport; month: DenetimReport }

const LAST_KEY = 'denetim:last'
const VIEW_KEY = 'denetim:view'
const finalKey = (key: string) => `denetim:final:${key}`
const REPORT_DIR = 'armada/denetim'
const USAGE_SCRIPT = 'scripts/daily-usage.mjs'
const USAGE_TIMEOUT_MS = 120_000
const GIT_TIMEOUT_MS = 10_000
const ARSIV = '_arsiv'
const DOCS_LESSONS = 'docs/DERSLER.md'
const MEMORY_DOCS = ['DEVIR.md', 'KARARLAR.md']

type Roots = { tools: Project[]; products: Project[]; repos: string[] }
type Upkeep0 = Omit<Upkeep, 'arsivNew'>

// $ alan yardımcılar `function` bildirimi olmalı: validate import ötesinde yalnız onları izler.
function git($: Api, root: string, args: string[]) {
  return run($, ['git', '-C', root, ...args], GIT_TIMEOUT_MS)
}
const lines = (out: string) => out.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
const baseOf = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path
const parentOf = (path: string) => path.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '')

/** Araç kökleri: kit klasörü (adı 'kit' ise üstü de) ve Claude config klasörü; geri kalan projeler ürün. */
async function rootsOf($: Api, list: readonly Project[], config: string): Promise<Roots> {
  const raw = config ? await readText($, joinPath(config, 'armada-kit.json')) : null
  let kitPath = ''
  try { kitPath = raw ? String((JSON.parse(raw) as { kitPath?: unknown }).kitPath ?? '') : '' } catch { kitPath = '' }
  const toolPaths = [kitPath, baseOf(kitPath).toLowerCase() === 'kit' ? parentOf(kitPath) : '', config].filter(Boolean)
  const tools = toolPaths.map(root => ({ id: root, name: baseOf(root), root }))
  const products = list.filter(p => classify(p.root, tools, []) !== 'arac')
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
  return counts.reduce((acc, c) => ({ ...acc, [c.k]: acc[c.k] + c.n }), { arac: 0, urun: 0, diger: 0 })
}

async function lessonRows($: Api, list: readonly Project[], span: Span): Promise<LessonRow[]> {
  const rows = await Promise.all(list.map(async p => {
    const [doc, claudeMd] = await Promise.all([readText($, joinPath(p.root, DOCS_LESSONS)), readText($, joinPath(p.root, 'CLAUDE.md'))])
    const entries = doc ? parseLessonEntries(doc) : []
    const rules = claudeMd ? parseYapma(claudeMd) : []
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

async function arsivCount($: Api, repo: string): Promise<number> {
  try {
    return (await $.fs.list(joinPath(repo, ARSIV))).length
  } catch {
    return 0
  }
}

/** Dönemden bağımsız bakım durumu: hafıza kontrolü, kit drift, arşiv toplamı. Bir kez ölçülür. */
async function upkeepNow($: Api, repos: readonly string[], kit: KitStatus | null): Promise<Upkeep0> {
  const memoryRepos = (await Promise.all(repos.map(async r => ((await hasMemory($, r)) ? r : '')))).filter(Boolean)
  let kontrol = { uyari: 0, bilgi: 0, checked: 0 }
  // Sırayla: her repo bir pwsh süreci, aynı anda onlarcası açılmasın.
  for (const repo of memoryRepos) {
    const res = await runHafiza($, ['kontrol', repo])
    const sum = res.ok ? parseKontrolSummary(res.out) : null
    if (sum) kontrol = { uyari: kontrol.uyari + sum.uyari, bilgi: kontrol.bilgi + sum.bilgi, checked: kontrol.checked + 1 }
  }
  const totals = await Promise.all(repos.map(r => arsivCount($, r)))
  return { ...kontrol, drift: kit?.drift ?? null, review: kit?.review ?? null, arsivTotal: totals.reduce((a, b) => a + b, 0) }
}

/** Dönemde _arsiv/ altına eklenen klasörler (git geçmişinden; içerik okunmaz). */
async function arsivNew($: Api, repos: readonly string[], span: Span): Promise<number> {
  const counts = await Promise.all(repos.map(async repo => {
    const res = await git($, repo, ['log', '--diff-filter=A', '--name-only', '--format=', ...sinceArgs(span), '--', ARSIV])
    return res.ok ? new Set(lines(res.out).map(l => l.split('/').slice(0, 2).join('/'))).size : 0
  }))
  return counts.reduce((a, b) => a + b, 0)
}

type Ctx = { list: readonly Project[]; roots: Roots; upkeep: Upkeep0; now: number }

async function buildReport($: Api, span: Span, ctx: Ctx): Promise<DenetimReport> {
  const [usage, commits, lessons, fresh] = await Promise.all([
    usageBalance($, span, ctx.roots), commitCounts($, span, ctx.roots), lessonRows($, ctx.list, span), arsivNew($, ctx.roots.repos, span),
  ])
  const share = (k: 'arac' | 'urun' | 'diger'): Share => ({ ...usage[k], commits: commits[k] })
  return {
    span, at: ctx.now, isFinal: isClosed(span, ctx.now),
    arac: share('arac'), urun: share('urun'), diger: share('diger'),
    lessons, upkeep: { ...ctx.upkeep, arsivNew: fresh },
  }
}

export const reportPath = (config: string, key: string) => joinPath(config, `${REPORT_DIR}/${key}.md`)

const parseView = (raw: unknown): DenetimView | null => {
  const v = raw as Partial<DenetimView> | null | undefined
  return v && typeof v === 'object' && v.week?.span && v.month?.span ? (v as DenetimView) : null
}

/** Kayıtlı son rapor (anında, IO'suz); panel atomuna register yazar. */
export async function loadDenetimView($: Api): Promise<DenetimView | null> {
  return parseView(await $.store.get(VIEW_KEY))
}

/**
 * Bekleyen dönemleri üretir ve yazar. `force` içinde bulunulan hafta+ayı her durumda yeniler (/denetim).
 * Dönen görünüm panelde gösterilir; hiçbir şey üretilmediyse null.
 */
export async function runDenetim($: Api, list: readonly Project[], kit: KitStatus | null, force = false): Promise<DenetimView | null> {
  const now = await $.clock.now()
  const config = await configDir($)
  if (!config) return null
  const last = force ? null : (((await $.store.get(LAST_KEY)) as string | undefined) ?? null)
  const candidates = pendingSpans(now, last, new Set())
  const finals = await Promise.all(candidates.map(async s => ((await $.store.get(finalKey(s.key))) === true ? s.key : '')))
  const spans = pendingSpans(now, last, new Set(finals.filter(Boolean)))
  if (!spans.length) return null
  const roots = await rootsOf($, list, config)
  const ctx: Ctx = { list, roots, upkeep: await upkeepNow($, roots.repos, kit), now }
  const reports: DenetimReport[] = []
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

/** /denetim cevabı: iki özet satırı, haftalık rapor ve dosya yolları. */
export const denetimText = (view: DenetimView, config: string): string => [
  summaryLine(view.week),
  summaryLine(view.month),
  '',
  renderReport(view.week),
  `Raporlar: ${reportPath(config, view.week.span.key)} · ${reportPath(config, view.month.span.key)}`,
].join('\n')
