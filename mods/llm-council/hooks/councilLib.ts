// llm-council: pure parts. Event reducer (the JSONL log is the truth; the pane is a replay of it),
// prompts of the three stages, ranking/confidence parsing and the aggregate ranking.
import type { Catalog, CouncilEvent, CouncilOptions, CouncilState, Effort, Line, MemberConfig, Seat, Stage } from '../types'

export const EMPTY: CouncilState = { id: null, topic: '', stage: 'idle', seats: [], lines: [], speaker: null, result: null, confidence: null, error: null, round: 0, budgetMs: null, startedAt: null, effort: null }

export const STAGE_LABEL: Record<Stage, string> = {
  idle: 'Table empty',
  opinions: '1 · Independent opinions',
  review: '2 · Anonymous cross-review',
  synthesis: '3 · Chair synthesis',
  done: 'Decision reached',
  failed: 'Council broke up',
}

export function apply(st: CouncilState, ev: CouncilEvent): CouncilState {
  switch (ev.type) {
    case 'start':
      return { ...EMPTY, id: ev.id, topic: ev.topic, seats: ev.seats, budgetMs: ev.budgetMs ?? null, startedAt: ev.t, effort: ev.effort ?? null }
    case 'stage':
      return { ...st, stage: ev.stage, round: ev.round ?? st.round }
    case 'status':
      return { ...st, seats: st.seats.map(s => (s.id === ev.member ? { ...s, status: ev.status, note: ev.note ?? s.note } : s)) }
    case 'say': {
      const line: Line = { member: ev.member, stage: ev.stage, text: ev.text, ...(ev.round ? { round: ev.round } : {}) }
      return { ...st, lines: [...st.lines, line], speaker: ev.member }
    }
    case 'result':
      return { ...st, stage: 'done', result: ev.markdown, confidence: ev.confidence, speaker: null }
    case 'error':
      return { ...st, stage: 'failed', error: ev.reason, speaker: null }
  }
}

/** JSONL text to events; a torn or foreign line is skipped, not fatal. */
export function parseEvents(text: string): CouncilEvent[] {
  const out: CouncilEvent[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    try {
      const ev = JSON.parse(line) as CouncilEvent
      if (ev && typeof ev.type === 'string' && typeof ev.t === 'number') out.push(ev)
    } catch {
      // half-written last line while the council is still talking
    }
  }
  return out
}

export const replay = (text: string): CouncilState => parseEvents(text).reduce(apply, EMPTY)

export function seatsFrom(members: readonly MemberConfig[], resolved: Record<string, { model: string | null; reason?: string }>): Seat[] {
  return members.map(m => {
    const r = resolved[m.id]
    const model = r ? r.model : m.model
    return { id: m.id, name: m.name, provider: m.provider, model: model ?? '—', isChair: !!m.chair, status: model ? 'waiting' : 'absent', note: model ? null : (r?.reason ?? 'unreachable') }
  })
}

/** The chair: the configured one if still seated, else the first Claude, else anyone left. */
export function pickChair(seats: readonly Seat[]): Seat | null {
  const alive = seats.filter(s => s.status !== 'dropped' && s.status !== 'absent')
  return alive.find(s => s.isChair) ?? alive.find(s => s.provider === 'anthropic') ?? alive[0] ?? null
}

export const LABELS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

// ---- prompts ----

export const SYSTEM = 'You are a member of an advisory council. Answer in the language of the question, but keep the headings and marker lines you are given (CONFIDENCE, REVISED OPINION, FINAL RANKING, Opinion A) in English, exactly as written. Be clear and concrete; no needless introduction or pleasantries. Do not make up what you do not know, and state your assumptions openly.'

export const opinionPrompt = (topic: string) =>
  `The council's topic:\n"""${topic}"""\n\nWrite your independent opinion (DEEP MODE: write 600-900 words, do not cut it short; give concrete numbers, files, commands and steps; mark your assumptions): your proposal, your strongest argument, your biggest risk. On the last line write "CONFIDENCE: <0-100>".`

export function reviewPrompt(topic: string, answers: readonly { label: string; text: string }[], round = 1): string {
  const body = answers.map(a => `### Opinion ${a.label}\n${a.text.trim()}`).join('\n\n')
  return [
    `The council's topic:\n"""${topic}"""`,
    ...(round > 1 ? [`This is review round ${round}: below are the revised opinions from the previous round. Do not repeat what is agreed; focus on the remaining disagreement and the weakest assumption.`] : []),
    `Anonymous opinions of the council members (one may be yours; whose it is does not matter):\n\n${body}`,
    'Your task:',
    '1. Write the strongest and the weakest point of each opinion, one sentence each.',
    '2. Under the heading "REVISED OPINION:", write your opinion after seeing the others in 250-450 words (if you changed your mind, say why).',
    '3. A "CONFIDENCE: <0-100>" line.',
    '4. At the very end, a ranking in exactly this format (best to worst, each opinion once):',
    'FINAL RANKING:',
    ...answers.map((a, i) => `${i + 1}. Opinion ${a.label}`),
  ].join('\n')
}

export function synthesisPrompt(
  topic: string,
  opinions: readonly { name: string; text: string }[],
  reviews: readonly { name: string; text: string }[],
  ranking: readonly { name: string; avg: number; votes: number }[],
  rounds = 1,
): string {
  const ops = opinions.map(o => `### ${o.name}\n${o.text.trim()}`).join('\n\n')
  const revs = reviews.map(r => `### Review by ${r.name}\n${r.text.trim()}`).join('\n\n')
  const rank = ranking.length ? ranking.map((r, i) => `${i + 1}. ${r.name} (average rank ${r.avg.toFixed(2)}, votes: ${r.votes})`).join('\n') : '(no ranking)'
  return [
    `You are the chair of the council. Topic:\n"""${topic}"""`,
    `## Stage 1: independent opinions\n${ops}`,
    `## Stage 2: anonymous cross-reviews and revised opinions${rounds > 1 ? ` (${rounds} rounds; the last one is shown here)` : ''}\n${revs || '(no reviews)'}`,
    `## Aggregate ranking (lower = better)\n${rank}`,
    'Write the joint decision of the council. Do not follow the majority blindly; weigh a minority opinion with strong reasoning. Use exactly these headings, 800-1400 words in total; fill in every heading, do not cut it short:',
    '## Decision\n(one paragraph, actionable)',
    '## Reasoning\n(8 points at most)',
    '## Details\n(the tables, roadmap and concrete suggestions the topic calls for; "None" if it calls for none)',
    '## Dissent\n(who objected to what and why; "None" if nobody did)',
    '## Confidence: <0-100>%\n(one sentence: why this much)',
  ].join('\n\n')
}

// ---- parsing ----

const LABEL_RE = /[Oo]pinion\s+([A-Z])\b/g

/** karpathy/llm-council's rule: the numbered list after FINAL RANKING, else any label in order. */
export function parseRanking(text: string, labels: readonly string[]): string[] {
  const at = text.lastIndexOf('FINAL RANKING')
  const section = at >= 0 ? text.slice(at) : text
  const seen: string[] = []
  for (const m of section.matchAll(LABEL_RE)) {
    const l = m[1] ?? ''
    if (labels.includes(l) && !seen.includes(l)) seen.push(l)
  }
  return seen
}

export function parseConfidence(text: string): number | null {
  const all = [...text.matchAll(/confidence[^0-9\n]{0,6}(\d{1,3})/gi)]
  const n = all.length ? Number(all.at(-1)?.[1]) : NaN
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null
}

/** Average position per member over every review that ranked it; lower is better. */
export function aggregate(rankings: readonly string[][], labelToMember: Record<string, string>): { member: string; avg: number; votes: number }[] {
  const sum = new Map<string, { total: number; votes: number }>()
  for (const ranking of rankings) {
    ranking.forEach((label, i) => {
      const member = labelToMember[label]
      if (!member) return
      const cur = sum.get(member) ?? { total: 0, votes: 0 }
      sum.set(member, { total: cur.total + i + 1, votes: cur.votes + 1 })
    })
  }
  return [...sum.entries()].map(([member, v]) => ({ member, avg: v.total / v.votes, votes: v.votes })).sort((a, b) => a.avg - b.avg || b.votes - a.votes)
}

/** The REVISED OPINION paragraph of a review, for the transcript; the whole text when absent. */
export function revisedView(text: string): string {
  const m = text.match(/REVISED OPINION\s*:?\s*([\s\S]*?)(?:\n\s*CONFIDENCE|\n\s*FINAL RANKING|$)/i)
  return (m?.[1] ?? text).trim()
}

export function excerpt(text: string, max: number): string {
  const flat = text.replace(/[#*_`>]/g, '').replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

// ---- per-meeting settings ----

export const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']
export const DEFAULT_EFFORT: Effort = 'high'
export const MINUTES_MIN = 1
export const MINUTES_MAX = 30
/** Claude models a meeting can seat by name; the host resolves and allowlist-checks the id. */
export const CLAUDE_MODELS = ['claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'] as const

const isEffort = (v: unknown): v is Effort => typeof v === 'string' && (EFFORTS as readonly string[]).includes(v)
const isBlank = (v: unknown) => v === undefined || v === null || v === ''

/** Checks the tool's raw arguments; members as a list or one comma-separated string. */
export function validateOptions(raw: { minutes?: unknown; effort?: unknown; members?: unknown }): CouncilOptions | { error: string } {
  const out: CouncilOptions = {}
  if (!isBlank(raw.minutes)) {
    const n = Number(raw.minutes)
    if (!Number.isFinite(n) || n < MINUTES_MIN || n > MINUTES_MAX) return { error: `minutes must be ${MINUTES_MIN}-${MINUTES_MAX} (got: ${String(raw.minutes)})` }
    out.minutes = n
  }
  if (!isBlank(raw.effort)) {
    if (!isEffort(raw.effort)) return { error: `effort must be one of ${EFFORTS.join(', ')} (got: ${String(raw.effort)})` }
    out.effort = raw.effort
  }
  if (!isBlank(raw.members)) {
    const list = (Array.isArray(raw.members) ? raw.members.map(String) : String(raw.members).split(',')).map(s => s.trim()).filter(Boolean)
    if (list.length) out.members = list
  }
  return out
}

const FLAG: Record<string, 'minutes' | 'effort' | 'members'> = {
  '--minutes': 'minutes',
  '--min': 'minutes',
  '--effort': 'effort',
  '--members': 'members',
}
const HELP_FLAG = '--help'

/** `/council [--minutes N] [--effort L] [--members a,b] <topic>`: flags lead, the rest is the topic. */
export function parseCouncilArgs(text: string): { topic: string; options: CouncilOptions } | { help: true } | { error: string } {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const raw: Record<string, string> = {}
  let i = 0
  while (i < words.length && words[i]!.startsWith('--')) {
    const flag = words[i]!.toLowerCase()
    if (flag === HELP_FLAG) return { help: true }
    const key = FLAG[flag]
    if (!key) return { error: `unknown setting: ${words[i]} (valid: --minutes, --effort, --members, --help)` }
    const value = words[i + 1]
    if (value === undefined || value.startsWith('--')) return { error: `no value for ${words[i]}` }
    raw[key] = value
    i += 2
  }
  const options = validateOptions(raw)
  if ('error' in options) return options
  return { topic: words.slice(i).join(' '), options }
}

/** Codex's own level for ours: the same if offered, else the strongest offered below it, else its lowest. */
export function mapEffort(level: Effort, supported: readonly string[]): string {
  if (!supported.length || supported.includes(level)) return level
  const below = EFFORTS.slice(0, EFFORTS.indexOf(level) + 1).reverse().find(l => supported.includes(l))
  return below ?? supported[0]!
}

const guestCodex = (slug: string): MemberConfig => ({ id: slug, name: slug, provider: 'openai', via: 'codex', model: slug })
const guestClaude = (id: string): MemberConfig => ({ id, name: id, provider: 'anthropic', via: 'model', model: id })

/** One token's member: config id/model, exact Codex slug, "codex" (strongest listed), a claude-* id, then a name part ("luna", "sonnet"). */
function resolveToken(key: string, config: readonly MemberConfig[], catalog: Catalog): MemberConfig | undefined {
  const inConfig = config.find(m => m.id.toLowerCase() === key || m.model.toLowerCase() === key)
  if (inConfig) return inConfig
  const asModel = (model: string) => config.find(m => m.model === model) ?? (model.startsWith('claude-') ? guestClaude(model) : guestCodex(model))
  const slug = key === 'codex' ? catalog.codex[0]?.slug : catalog.codex.find(c => c.slug === key)?.slug
  if (slug) return asModel(slug)
  if (key.startsWith('claude-')) return guestClaude(key)
  const part = catalog.claude.find(c => c.split('-').includes(key)) ?? catalog.codex.find(c => c.slug.split('-').includes(key))?.slug
  return part ? asModel(part) : undefined
}

/** The meeting's members from `name[:effort]` tokens; a model outside the config sits as a one-meeting guest. */
export function pickMembers(tokens: readonly string[], config: readonly MemberConfig[], catalog: Catalog): { members: MemberConfig[] } | { error: string } {
  const out: MemberConfig[] = []
  for (const token of tokens) {
    const [name = '', level] = token.split(':').map(s => s.trim())
    if (level !== undefined && !isEffort(level)) return { error: `${token}: effort must be one of ${EFFORTS.join(', ')}` }
    const member = resolveToken(name.toLowerCase(), config, catalog)
    if (!member) return { error: `unknown member: ${name}. Available: ${modelList(config, catalog)}` }
    if (!out.some(m => m.id === member.id)) out.push(level ? { ...member, effort: level } : member)
  }
  return out.length ? { members: out } : { error: 'the member list is empty' }
}

/** Every name a meeting accepts, in full, for the tool description and /council help. */
export function modelList(config: readonly MemberConfig[], catalog: Catalog): string {
  const cfg = config.map(m => `${m.id}=${m.model}${m.chair ? ' (chair)' : ''}`).join(', ')
  return `config members: ${cfg} · Claude: ${catalog.claude.join(', ')} · Codex ("codex" = the first): ${catalog.codex.map(c => c.slug).join(', ') || '(could not read the list)'}`
}

// ---- time budget ----

/** The host's process.run ceiling, also kept for Claude calls: no single call runs longer. */
export const CALL_CEILING_MS = 600_000
/** Share of the budget held back for the chair's synthesis. */
export const SYNTH_RESERVE_SHARE = 0.3
/** No call gets less, so a nearly spent budget still lets the chair write. */
export const MIN_CALL_MS = 30_000
export const MAX_REVIEW_ROUNDS = 4

/** A call's time limit: the ceiling without a budget; with one, what is left (minus the chair's reserve before synthesis). */
export function callTimeout(budgetMs: number | null, elapsedMs: number, isSynthesis: boolean): number {
  if (budgetMs === null) return CALL_CEILING_MS
  const left = budgetMs - elapsedMs - (isSynthesis ? 0 : budgetMs * SYNTH_RESERVE_SHARE)
  return Math.min(CALL_CEILING_MS, Math.max(MIN_CALL_MS, Math.round(left)))
}

/**
 * Whether cross-review round `round` (1-based) is held. No budget: exactly one, as before. With one: while
 * a round as long as the last still fits before the chair's reserve, the views have not converged, and
 * under MAX_REVIEW_ROUNDS.
 */
export function shouldReview(p: { budgetMs: number | null; elapsedMs: number; round: number; lastRoundMs: number; isConverged: boolean }): boolean {
  if (p.round > MAX_REVIEW_ROUNDS) return false
  if (p.budgetMs === null) return p.round === 1
  if (p.round > 1 && p.isConverged) return false
  return p.budgetMs * (1 - SYNTH_RESERVE_SHARE) - p.elapsedMs >= p.lastRoundMs
}

/** Converged: every reviewer put the same view first. */
export const isConverged = (rankings: readonly string[][]): boolean => rankings.length > 1 && rankings.every(r => r[0] !== undefined && r[0] === rankings[0]![0])

/** The pane's clock line: round, time left and effort. */
export function clockLine(st: CouncilState, now: number): string | null {
  if (!st.id) return null
  const parts: string[] = []
  if (st.round > 0) parts.push(`round ${st.round}`)
  if (st.budgetMs !== null && st.startedAt !== null) {
    const left = Math.max(0, st.budgetMs - (now - st.startedAt))
    const isLive = st.stage !== 'done' && st.stage !== 'failed'
    const mmss = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}`
    parts.push(isLive ? `${mmss} left of ${st.budgetMs / 60000} min` : `budget ${st.budgetMs / 60000} min`)
  }
  if (st.effort) parts.push(`effort ${st.effort}`)
  return parts.length ? parts.join(' · ') : null
}
