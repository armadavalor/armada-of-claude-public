export type Provider = 'anthropic' | 'openai' | 'local'

/** How a member is reached: the session's own API client, the codex CLI, or ollama. */
export type Via = 'model' | 'codex' | 'ollama'

/** One entry of council.config.json; `model: "auto"` resolves at convene time. */
export type MemberConfig = {
  id: string
  name: string
  provider: Provider
  via: Via
  model: string
  chair?: boolean
  /** This member's own effort; a meeting's `name:level` wins over it. */
  effort?: Effort
}

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** Per-meeting settings, from the convene tool or `/council --minutes … --effort … --members …`. */
export type CouncilOptions = { minutes?: number; effort?: Effort; members?: string[] }

/** The models a meeting may seat beyond the config: Codex from ~/.codex/models_cache.json, Claude by name. */
export type Catalog = { codex: { slug: string; levels: string[] }[]; claude: readonly string[] }

export type Stage = 'idle' | 'opinions' | 'review' | 'synthesis' | 'done' | 'failed'

export type MemberStatus = 'waiting' | 'thinking' | 'done' | 'dropped' | 'absent'

export type Seat = {
  id: string
  name: string
  provider: Provider
  model: string
  isChair: boolean
  status: MemberStatus
  note: string | null
}

export type CouncilEvent =
  | { t: number; type: 'start'; id: string; topic: string; seats: Seat[]; budgetMs?: number | null; effort?: Effort }
  | { t: number; type: 'stage'; stage: Stage; round?: number }
  | { t: number; type: 'status'; member: string; status: MemberStatus; note?: string }
  | { t: number; type: 'say'; member: string; stage: Stage; text: string; round?: number }
  | { t: number; type: 'result'; markdown: string; confidence: number | null }
  | { t: number; type: 'error'; reason: string }

export type Line = { member: string; stage: Stage; text: string; round?: number }

export type CouncilState = {
  id: string | null
  topic: string
  stage: Stage
  seats: Seat[]
  lines: Line[]
  /** The member whose words arrived last: lit at the table. */
  speaker: string | null
  result: string | null
  confidence: number | null
  error: string | null
  /** The cross-review round in progress or last held; 0 before the first. */
  round: number
  /** The meeting's time budget; null = no budget (one review round, as before). */
  budgetMs: number | null
  startedAt: number | null
  effort: Effort | null
}

declare module 'claude-code' {
  interface PluginState {
    'llm-council': {
      council: CouncilState
      paneOpen: boolean
    }
  }
}
