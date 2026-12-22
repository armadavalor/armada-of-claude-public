/** Pure helpers for the subagent panel (no engine access). */
import type { SavvyAgent } from '../types'

export type { SavvyAgent }
export type SavvyStatus = SavvyAgent['status']

/** Panel status from the engine's AgentStatus values: pending and waiting count as running, anything not listed here as done. */
const RUNNING = new Set(['pending', 'running', 'waiting'])
const FAILED = new Set(['failed', 'killed'])
const TOKENS_PER_KILO = 1000
const FAMILIES = ['opus', 'sonnet', 'haiku'] as const

export const mapStatus = (engine: string): SavvyStatus =>
  RUNNING.has(engine) ? 'running' : FAILED.has(engine) ? 'failed' : 'done'

/** `claude-sonnet-5-5` -> `sonnet`; an unknown name stays as it is, an empty one becomes `?`. */
export const modelFamily = (model: string): string => {
  const m = model.toLowerCase()
  return FAMILIES.find(f => m.includes(f)) ?? (m.trim() || '?')
}

export const running = (agents: readonly SavvyAgent[]): SavvyAgent[] => agents.filter(a => a.status === 'running')

export const totalTokens = (u: { input_tokens: number; output_tokens: number; cache_creation_input_tokens: number }): number =>
  u.input_tokens + u.output_tokens + u.cache_creation_input_tokens

const kilo = (n: number): number => Math.max(0, Math.round(n / TOKENS_PER_KILO))

/** `sonnet×2 haiku×1` (most frequent first, ties by name). */
export const modelMix = (agents: readonly SavvyAgent[]): string => {
  const counts = new Map<string, number>()
  for (const a of agents) counts.set(modelFamily(a.model), (counts.get(modelFamily(a.model)) ?? 0) + 1)
  return [...counts].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([m, n]) => `${m}×${n}`).join(' ')
}

/** Band text while an agent is running, otherwise null. */
export const bandText = (agents: readonly SavvyAgent[]): string | null => {
  const live = running(agents)
  if (live.length === 0) return null
  const tokens = live.reduce((s, a) => s + a.tokens, 0)
  return `${live.length} agent${live.length === 1 ? '' : 's'} running · ${modelMix(live)} · ~${kilo(tokens)}k tokens`
}

export const durationLabel = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, '0')}s`
}

export const upsert = (agents: readonly SavvyAgent[], next: SavvyAgent): SavvyAgent[] =>
  agents.some(a => a.id === next.id) ? agents.map(a => (a.id === next.id ? next : a)) : [...agents, next]

export const addTokens = (agents: readonly SavvyAgent[], id: string, tokens: number, model?: string): SavvyAgent[] =>
  agents.map(a => (a.id === id ? { ...a, tokens: a.tokens + tokens, model: a.model === '?' && model ? model : a.model } : a))

/** Applies the statuses in the engine's list to the panel records; a record not in the list stays as it is. */
export const applyStatuses = (agents: readonly SavvyAgent[], list: readonly { id: string; status: string }[]): SavvyAgent[] =>
  agents.map(a => {
    const row = list.find(r => r.id === a.id)
    return row ? { ...a, status: mapStatus(row.status) } : a
  })
