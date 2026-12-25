export type RuleId = 'brake'
/** `fill` is what Apply puts in the prompt box. */
export type Suggestion = { readonly id: RuleId; readonly text: string; readonly applyLabel: string; readonly fill: string }

export type Note ={ text: string; at: number; kind: 'auto' | 'handoff' }

export type ProjectRow = {
  id: string
  name: string
  branch: string
  ahead: number
  behind: number
  dirty: number
  lastCommitAt: number
  lastCommitSubject: string
  note: Note | null
  error: string | null
}

export type QuotaWindow = { label: string; percentUsed: number; resetsAt: number | null }

export type QuotaRow = {
  provider: string
  /** Account type (team, max …), where the card must tell two accounts apart. */
  plan?: string
  windows: QuotaWindow[]
  asOf: number | null
  missing: string | null
}

export type UsageSession = {
  id: string
  title: string
  project: string
  model: string
  input: number
  cacheWrite: number
  cacheRead: number
  output: number
  total: number
  lastAt: number
  cwd?: string
}

export type UsageProvider = { provider: string; sessions: UsageSession[]; missing: string | null }

export type DailyUsage = { date: string; providers: UsageProvider[]; at: number }
export type DaySpend = { date: string; total: number }
export type UsageHistory = { days: DaySpend[] }

/** Drift counts grouped by what fixes them. */
export type KitParts = { readonly toLive: number; readonly toKit: number; readonly unregistered: number; readonly conflict: number; readonly broken: number }
export type FirstStep = { readonly key: string; readonly text: string; readonly isDone: boolean }

/** One installed skill; `isKit` false = it came with this environment, not the Armada kit. */
export type SkillRow = { readonly name: string; readonly where: 'user' | 'project'; readonly isKit: boolean }
/** The versions come from two small files and are always there; `drift` and `review` are null until install.ps1 -Check has answered. */
export type KitStatus = { readonly version: string; readonly installed: string; readonly drift: number | null; readonly review: number | null; readonly parts: KitParts }

export type Span = { kind: 'week' | 'month'; key: string; from: string; to: string }
export type Share = { tokens: number; sessions: number; commits: number }
export type LessonRow = { name: string; newLessons: number; repeats: number; promoted: number; rules: number; idle: string[] }
export type Upkeep = {
  warnings: number; info: number; checked: number
  drift: number | null; review: number | null
  archiveTotal: number; archiveNew: number
}
export type AuditReport = {
  span: Span; at: number; isFinal: boolean
  tool: Share; product: Share; other: Share
  lessons: LessonRow[]; upkeep: Upkeep
}

declare module 'claude-code' {
  interface PluginState {
    'armada': {
      projects: ProjectRow[]
      quotas: QuotaRow[]
      /** When the oldest value on show was read; 0 before the first read. */
      refreshedAt: number
      isRefreshing: boolean
      openProjects: string[]
      hubOpen: boolean
      tempoOff: boolean
      kitStatus: KitStatus | null
      dailyUsage: DailyUsage | null
      usageHistory: UsageHistory | null
      openUsage: string[]
      suggestion: Suggestion | null
      setupSteps: FirstStep[] | null
      projectTotal: number
      projectAddOpen: boolean
      projectError: string
      audit: { week: AuditReport; month: AuditReport } | null
      /** K1/K2 line of the Audit section, computed when it opens (not while drawing). */
      auditMetrics: string | null
      /** Hub section ids whose body is shown (persisted in the store). */
      openSections: string[]
      /** Installed user + project skills, classified against the kit; null until read. */
      skills: SkillRow[] | null
      alerts: { brake: boolean; five: boolean }
    }
  }
}
