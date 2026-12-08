import type { DailyUsage, DaySpend, QuotaRow, QuotaWindow, UsageProvider, UsageSession, SkillRow } from '../types'

export type Project = { id: string; name: string; root: string }

/** Plugin option entry: "Ad=Yol" (ör. "MyApp=C:/dev/myapp"). */
const PROJECT_ENTRY = /^\s*([^=]+?)\s*=\s*(.+?)\s*$/

export const slug = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

/** Entry separators: `plugin configure` stores a multiple option as one comma-joined string. */
const ENTRY_SEPARATOR = /[,\r\n]+/

/** A plugin option as a trimmed string list (array or comma/newline-joined string). */
export const optionList = (value: unknown): readonly string[] => {
  const raw = Array.isArray(value) ? value : [value]
  return raw
    .filter((v): v is string => typeof v === 'string')
    .flatMap(v => v.split(ENTRY_SEPARATOR))
    .map(v => v.trim())
    .filter(v => v.length > 0)
}

/** Parses the `projects` option; malformed entries and duplicate ids are skipped. */
export const parseProjects = (entries: readonly string[]): readonly Project[] =>
  entries.reduce<readonly Project[]>((acc, entry) => {
    const [, name, root] = PROJECT_ENTRY.exec(entry) ?? []
    const id = name ? slug(name) : ''
    if (!name || !root || !id || acc.some(p => p.id === id)) return acc
    return [...acc, { id, name, root }]
  }, [])

/** What the panel adds to and hides from the `projects` option: "Ad=Yol" entries and project ids. */
export type ProjectLayer = { readonly added: readonly string[]; readonly hidden: readonly string[] }

/** The projects the panel shows: option + panel-added entries (first id wins), minus the hidden ids. */
export const effectiveProjects = (optionEntries: readonly string[], layer: ProjectLayer): readonly Project[] =>
  parseProjects([...optionEntries, ...layer.added]).filter(p => !layer.hidden.includes(p.id))

/** One typed "Ad=Yol" line: the project, or the reason it is refused (format only; the caller checks the path and duplicates). */
export const parseProjectInput = (text: string): { project: Project } | { error: string } => {
  const [, name, root] = PROJECT_ENTRY.exec(text) ?? []
  if (!name || !root) return { error: 'Biçim Ad=Yol olmalı (ör. Oyun=D:/oyun)' }
  const id = slug(name)
  return id ? { project: { id, name, root } } : { error: 'Ad en az bir harf ya da rakam içermeli' }
}

/** Adds a project to the layer: un-hides its id and stores the entry unless the option already provides that id. */
export const addToLayer = (layer: ProjectLayer, optionEntries: readonly string[], p: Project): ProjectLayer => ({
  added: parseProjects(optionEntries).some(o => o.id === p.id) ? layer.added : [...layer.added, `${p.name}=${p.root}`],
  hidden: layer.hidden.filter(id => id !== p.id),
})

/** Removes a project from the panel only: drops its added entry and hides its id when the option provides it. */
export const removeFromLayer = (layer: ProjectLayer, optionEntries: readonly string[], id: string): ProjectLayer => ({
  added: layer.added.filter(entry => parseProjects([entry])[0]?.id !== id),
  hidden: parseProjects(optionEntries).some(o => o.id === id) && !layer.hidden.includes(id) ? [...layer.hidden, id] : layer.hidden,
})

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export const normalizePath = (path: string): string =>
  path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

export const projectForCwd = (cwd: string, projects: readonly Project[]): Project | null => {
  const here = normalizePath(cwd)
  return (
    projects.find(p => {
      const root = normalizePath(p.root)
      return here === root || here.startsWith(`${root}/`)
    }) ?? null
  )
}

export type GitStatus = { branch: string; ahead: number; behind: number; dirty: number }

/** Parses `git status --porcelain=v1 -b`. */
export const parseGitStatus = (out: string): GitStatus => {
  const lines = out.split(/\r?\n/).filter(l => l.length > 0)
  const head = lines[0]?.startsWith('## ') ? lines[0].slice(3) : ''
  const branchPart = head.split('...')[0] ?? ''
  const branch = branchPart.startsWith('No commits yet on ')
    ? branchPart.slice('No commits yet on '.length)
    : branchPart || '?'
  const ahead = Number(/ahead (\d+)/.exec(head)?.[1] ?? 0)
  const behind = Number(/behind (\d+)/.exec(head)?.[1] ?? 0)
  const dirty = lines.filter(l => !l.startsWith('## ')).length
  return { branch, ahead, behind, dirty }
}

/** Parses `git log -1 --format=%ct%x1f%s`. */
export const parseLastCommit = (out: string): { at: number; subject: string } => {
  const [ts = '', subject = ''] = out.trim().split('\x1f')
  const seconds = Number(ts)
  return { at: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0, subject }
}

export const relTime = (at: number, now: number): string => {
  if (!at) return '—'
  const diff = Math.max(0, now - at)
  if (diff < MINUTE) return 'az önce'
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)} dk önce`
  if (diff < DAY) return `${Math.floor(diff / HOUR)} sa önce`
  return `${Math.floor(diff / DAY)} g önce`
}

export const untilTime = (at: number | null, now: number): string => {
  if (!at) return ''
  const diff = at - now
  if (diff <= 0) return 'sıfırlandı'
  if (diff < HOUR) return `${Math.ceil(diff / MINUTE)} dk sonra`
  if (diff < DAY) return `${Math.floor(diff / HOUR)} sa ${Math.floor((diff % HOUR) / MINUTE)} dk sonra`
  return `${Math.floor(diff / DAY)} g ${Math.floor((diff % DAY) / HOUR)} sa sonra`
}

const windowLabel = (minutes: number): string =>
  minutes >= 10_000 ? 'haftalık' : minutes >= 60 ? `${Math.round(minutes / 60)} saat` : `${minutes} dk`

type CodexWindow = { used_percent?: number; window_minutes?: number; resets_at?: number }

const toWindow = (w: CodexWindow | undefined | null): QuotaWindow | null =>
  w && typeof w.used_percent === 'number'
    ? {
        label: windowLabel(w.window_minutes ?? 0),
        percentUsed: w.used_percent,
        resetsAt: typeof w.resets_at === 'number' ? w.resets_at * 1000 : null,
      }
    : null

/** Parses one Codex rollout jsonl line that carries `rate_limits`. */
export const parseCodexLine = (line: string): QuotaRow | null => {
  let parsed: unknown
  try {
    parsed = JSON.parse(line)
  } catch {
    return null
  }
  const obj = parsed as { timestamp?: string; payload?: { rate_limits?: Record<string, unknown> } }
  const limits = obj.payload?.rate_limits as
    | { primary?: CodexWindow; secondary?: CodexWindow }
    | undefined
  if (!limits) return null
  const windows = [toWindow(limits.primary), toWindow(limits.secondary)].filter(
    (w): w is QuotaWindow => w !== null,
  )
  const asOf = obj.timestamp ? Date.parse(obj.timestamp) : NaN
  return {
    provider: 'Codex',
    windows,
    asOf: Number.isFinite(asOf) ? asOf : null,
    missing: windows.length === 0 ? 'oran verisi yok' : null,
  }
}

type AppServerWindow = { usedPercent?: number; windowDurationMins?: number | null; resetsAt?: number | null }

/**
 * Parses `codex app-server` stdout: the `account/rateLimits/read` answer (id 2) is live,
 * fetched from the account just now, so it is stamped `now`, not with a session's time.
 */
export const parseCodexAppServer = (stdout: string, now: number): QuotaRow | null => {
  for (const line of stdout.split('\n')) {
    let msg: { id?: number; result?: { rateLimits?: { primary?: AppServerWindow | null; secondary?: AppServerWindow | null } } }
    try {
      msg = JSON.parse(line)
    } catch {
      continue
    }
    const limits = msg.id === 2 ? msg.result?.rateLimits : undefined
    if (!limits) continue
    const windows = [limits.primary, limits.secondary]
      .map(w => toWindow(w ? { used_percent: w.usedPercent, window_minutes: w.windowDurationMins ?? 0, resets_at: w.resetsAt ?? undefined } : null))
      .filter((w): w is QuotaWindow => w !== null)
    return { provider: 'Codex', windows, asOf: now, missing: windows.length === 0 ? 'oran verisi yok' : null }
  }
  return null
}

const CLAUDE_KINDS: Record<string, string> = { five_hour: '5 saat', seven_day: 'haftalık' }

export type ClaudeLimit = { kind: string; percentUsed: number; resetsAt?: string }

/** Cached limits still in their window: a window whose reset passed no longer tells the truth. */
export const liveLimits = (limits: readonly ClaudeLimit[], now: number): ClaudeLimit[] =>
  limits.filter(l => {
    const reset = l.resetsAt ? Date.parse(l.resetsAt) : NaN
    return !Number.isFinite(reset) || reset > now
  })

export const claudeQuota = (limits: readonly ClaudeLimit[], now: number, asOf: number = now): QuotaRow => {
  const windows = limits.map(l => ({
    label: CLAUDE_KINDS[l.kind] ?? l.kind.replace(/_/g, ' '),
    percentUsed: l.percentUsed,
    resetsAt: l.resetsAt ? Date.parse(l.resetsAt) || null : null,
  }))
  return {
    provider: 'Claude',
    windows,
    asOf,
    missing: windows.length === 0 ? 'ilk yanıttan sonra gelir' : null,
  }
}

export const clip = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

export const autoNoteText = (prompt: string, answer: string): string =>
  `Son istek: ${clip(prompt, 120)} → ${clip(answer, 160)}`

export const percentColor = (pct: number): 'success' | 'warning' | 'error' =>
  pct >= 85 ? 'error' : pct >= 60 ? 'warning' : 'success'

const BAR_FULL = '█'
const BAR_EMPTY = '░'

/** Fixed-width text gauge for a 0-100 percentage. */
export const bar = (pct: number, width: number): string => {
  const ratio = Math.min(100, Math.max(0, pct)) / 100
  const filled = Math.round(ratio * width)
  return BAR_FULL.repeat(filled) + BAR_EMPTY.repeat(width - filled)
}

/** Drift counts grouped by what fixes them. */
export type KitParts = { readonly toLive: number; readonly toKit: number; readonly unregistered: number; readonly conflict: number; readonly broken: number }
export type KitStatus = { readonly version: string; readonly installed: string; readonly drift: number; readonly review: number; readonly parts: KitParts }

const PART_OF: Readonly<Record<string, keyof KitParts>> = {
  'kit-yeni': 'toLive', 'canlida-yok': 'toLive',
  'canli-yeni': 'toKit', 'kitte-yok': 'toKit',
  kayitsiz: 'unregistered',
  cakisma: 'conflict', farkli: 'conflict',
  'kirik-atif': 'broken',
}

const NO_PARTS: KitParts = { toLive: 0, toKit: 0, unregistered: 0, conflict: 0, broken: 0 }

const kitParts = (items: readonly unknown[]): KitParts =>
  items.reduce<KitParts>((acc, it) => {
    const status = typeof it === 'object' && it !== null ? (it as { status?: unknown }).status : undefined
    const part = typeof status === 'string' ? PART_OF[status] : undefined
    return part ? { ...acc, [part]: acc[part] + 1 } : acc
  }, NO_PARTS)

/** install.ps1 may print warnings (old Claude Code, video tool) after its JSON line. */
const lastJsonLine = (text: string): string =>
  text.split('\n').map(l => l.trim()).filter(l => l.startsWith('{')).pop() ?? ''

/** Output of `install.ps1 -Check -Json`; null when it is not that. */
export const parseKitCheck = (text: string): KitStatus | null => {
  try {
    const o: unknown = JSON.parse(lastJsonLine(text))
    if (typeof o !== 'object' || o === null) return null
    const r = o as Record<string, unknown>
    if (typeof r.drift !== 'number' || typeof r.review !== 'number') return null
    const items = Array.isArray(r.items) ? r.items : []
    return { version: typeof r.version === 'string' ? r.version : '', installed: '', drift: r.drift, review: r.review, parts: kitParts(items) }
  } catch {
    return null
  }
}

/** Kit repo is ahead of what install.ps1 last wrote to ~/.claude. */
export const isKitBehind = (kit: KitStatus | null): boolean =>
  !!kit && kit.installed !== '' && kit.version !== '' && kit.installed !== kit.version

const CHECK_HINT = '(install.ps1 -Check listeler)'

/** Plain-language warning lines for the kit block; empty when all is in sync. */
export const kitLines = (kit: KitStatus | null): readonly string[] => {
  if (!kit) return []
  const p = kit.parts ?? NO_PARTS // state saved before parts existed
  const grouped = p.toLive + p.toKit + p.unregistered + p.conflict + p.broken
  return [
    isKitBehind(kit) ? `Kit: ${kit.version} hazır, bu makinede ${kit.installed} kurulu · ⬆ Kiti güncelle` : '',
    p.toLive > 0 ? `Kit: ${p.toLive} dosya kitte güncellendi, bu makineye henüz kopyalanmadı` : '',
    p.toKit > 0 ? `Kit: ${p.toKit} dosya bu makinede değişti, kite geri yazılmadı (eşitleyince kit reposunda commit bekler)` : '',
    p.conflict > 0 ? `Kit: ${p.conflict} dosya hem kitte hem makinede değişti; elle birleştir ${CHECK_HINT}` : '',
    p.broken > 0 ? `Kit: ${p.broken} skill bağlantısı kırık ${CHECK_HINT}` : '',
    kit.drift > grouped ? `Kit: ${kit.drift - grouped} dosya kitle bu makine arasında farklı ${CHECK_HINT}` : '',
    kit.review > 0 ? `Kit: ${kit.review} bilgi 30 günü geçti · GOZDEN-GECIR.md` : '',
  ].filter((line) => line !== '')
}

export type { SkillRow }

/** Names the kit knows: its own skills/ folders plus manifest `external` and `ignore`, as install.ps1 counts them. */
export const kitSkillNames = (kitSkillDirs: readonly string[], manifest: unknown): ReadonlySet<string> => {
  const m = (typeof manifest === 'object' && manifest !== null ? manifest : {}) as { external?: unknown; ignore?: unknown }
  const external = Array.isArray(m.external) ? m.external.map(x => (x as { name?: unknown })?.name) : []
  const ignore = Array.isArray(m.ignore) ? m.ignore : []
  return new Set([...kitSkillDirs, ...external, ...ignore].filter((x): x is string => typeof x === 'string'))
}

/** User and project skills, kit ones first then this-env-only, each by name. Without a kit (null) all count as kit. */
export const classifySkills = (user: readonly string[], project: readonly string[], kit: ReadonlySet<string> | null): SkillRow[] =>
  [...user.map(name => ({ name, where: 'kullanıcı' as const })), ...project.map(name => ({ name, where: 'proje' as const }))]
    .map(s => ({ ...s, isKit: kit === null || kit.has(s.name) }))
    .sort((a, b) => Number(a.isKit === false) - Number(b.isKit === false) || a.name.localeCompare(b.name))

/** Section summary: "24 skill · 3 yalnız bu env". */
export const skillSummary = (rows: readonly SkillRow[]): string => {
  const local = rows.filter(r => !r.isKit).length
  return rows.length === 0 ? '' : `${rows.length} skill${local ? ` · ${local} yalnız bu env` : ''}`
}

/** Files the ⇄ Eşitle button can copy without a manual merge. */
export const kitSyncable = (kit: KitStatus | null): number => (kit?.parts ? kit.parts.toLive + kit.parts.toKit : 0)

/** Toast for `install.ps1 -Sync`; null when the output is not its JSON line. */
export const kitSyncToast = (text: string): string | null => {
  try {
    const o: unknown = JSON.parse(lastJsonLine(text))
    if (typeof o !== 'object' || o === null) return null
    const { toLive, toKit, left } = o as Record<string, unknown>
    if (typeof toLive !== 'number' || typeof toKit !== 'number' || typeof left !== 'number') return null
    if (toLive + toKit === 0) return left > 0 ? `Kit: eşitlenecek dosya yok, ${left} dosya elle birleştirilmeli` : 'Kit: zaten eşit'
    const done = [toLive > 0 ? `${toLive} dosya bu makineye` : '', toKit > 0 ? `${toKit} dosya kite` : ''].filter(Boolean).join(', ')
    const extra = [toKit > 0 ? 'kit reposunda commit bekliyor' : '', left > 0 ? `${left} dosya elle birleştirilmeli` : ''].filter(Boolean)
    return [`Kit eşitlendi: ${done} yazıldı`, ...extra].join(' · ')
  } catch {
    return null
  }
}

/** Header label: installed kit version, falling back to the repo version. */
export const kitVersionLabel = (kit: KitStatus | null): string => {
  const v = kit?.installed || kit?.version
  return v ? `v${v}` : ''
}

const USAGE_NUMBERS = ['input', 'cacheWrite', 'cacheRead', 'output', 'total', 'lastAt'] as const

const toSession = (raw: unknown): UsageSession | null => {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || USAGE_NUMBERS.some(k => typeof r[k] !== 'number')) return null
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  return {
    id: r.id, title: str(r.title), project: str(r.project), model: str(r.model),
    input: r.input as number, cacheWrite: r.cacheWrite as number, cacheRead: r.cacheRead as number,
    output: r.output as number, total: r.total as number, lastAt: r.lastAt as number,
    ...(typeof r.cwd === 'string' && r.cwd ? { cwd: r.cwd } : {}),
  }
}

/** Reads scripts/daily-usage.mjs output; drops malformed sessions, biggest first. */
export const parseDailyUsage = (text: string): Omit<DailyUsage, 'at'> | null => {
  let data: unknown
  try { data = JSON.parse(text) } catch { return null }
  const d = data as { date?: unknown; providers?: unknown }
  if (!d || typeof d.date !== 'string' || !Array.isArray(d.providers)) return null
  const providers: UsageProvider[] = d.providers.flatMap(p => {
    if (!p || typeof p.provider !== 'string') return []
    const sessions = (Array.isArray(p.sessions) ? p.sessions : [])
      .map(toSession)
      .filter((s: UsageSession | null): s is UsageSession => s !== null)
      .sort((a: UsageSession, b: UsageSession) => b.total - a.total)
    return [{ provider: p.provider, sessions, missing: typeof p.missing === 'string' ? p.missing : null }]
  })
  return { date: d.date, providers }
}

/** Reads `daily-usage.mjs --days N`: well-formed days, oldest first; null when nothing usable. */
export const parseDailySeries = (text: string): DaySpend[] | null => {
  let data: unknown
  try { data = JSON.parse(text) } catch { return null }
  const days = (data as { days?: unknown } | null)?.days
  if (!Array.isArray(days)) return null
  const ok = days.filter((d): d is DaySpend => typeof d?.date === 'string' && typeof d?.total === 'number' && d.total >= 0)
  return ok.length ? ok : null
}

export type UsageSum = { input: number; cacheWrite: number; cacheRead: number; output: number; total: number }

export const providerTotal = (p: Pick<UsageProvider, 'sessions'>): UsageSum =>
  p.sessions.reduce(
    (acc, s) => ({
      input: acc.input + s.input, cacheWrite: acc.cacheWrite + s.cacheWrite, cacheRead: acc.cacheRead + s.cacheRead,
      output: acc.output + s.output, total: acc.total + s.total,
    }),
    { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, total: 0 },
  )

export const dailyTotal = (providers: readonly Pick<UsageProvider, 'sessions'>[]): number =>
  providers.reduce((sum, p) => sum + providerTotal(p).total, 0)

const TOKEN_UNITS: readonly [number, string][] = [[1e9, 'B'], [1e6, 'M'], [1e3, 'k']]

/** 950, 12.4k, 340k, 2.35M: three significant digits at most. */
export const fmtTokens = (n: number): string => {
  const unit = TOKEN_UNITS.find(([size]) => n >= size)
  if (!unit) return String(Math.round(n))
  const v = n / unit[0]
  const digits = v >= 100 ? 0 : v >= 10 ? 1 : 2
  return `${Number(v.toFixed(digits))}${unit[1]}`
}
