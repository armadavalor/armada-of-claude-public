// llm-council: pure parts. Event reducer (the JSONL log is the truth; the pane is a replay of it),
// prompts of the three stages, ranking/confidence parsing and the aggregate ranking.
import type { Catalog, CouncilEvent, CouncilOptions, CouncilState, Effort, Line, MemberConfig, Seat, Stage } from '../types'

export const EMPTY: CouncilState = { id: null, topic: '', stage: 'idle', seats: [], lines: [], speaker: null, result: null, confidence: null, error: null, round: 0, budgetMs: null, startedAt: null, effort: null }

export const STAGE_LABEL: Record<Stage, string> = {
  idle: 'Masa boş',
  opinions: '1 · Bağımsız görüşler',
  review: '2 · Anonim çapraz değerlendirme',
  synthesis: '3 · Başkan sentezi',
  done: 'Karar çıktı',
  failed: 'Konsey dağıldı',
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
    return { id: m.id, name: m.name, provider: m.provider, model: model ?? '—', isChair: !!m.chair, status: model ? 'waiting' : 'absent', note: model ? null : (r?.reason ?? 'erişilemiyor') }
  })
}

/** The chair: the configured one if still seated, else the first Claude, else anyone left. */
export function pickChair(seats: readonly Seat[]): Seat | null {
  const alive = seats.filter(s => s.status !== 'dropped' && s.status !== 'absent')
  return alive.find(s => s.isChair) ?? alive.find(s => s.provider === 'anthropic') ?? alive[0] ?? null
}

export const LABELS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

// ---- prompts ----

export const SYSTEM = 'Bir danışma konseyinin üyesisin. Türkçe, net ve somut yaz; gereksiz giriş ve nezaket cümlesi yok. Bilmediğini uydurma, varsayımını açıkça söyle.'

export const opinionPrompt = (topic: string) =>
  `Konseyin konusu:\n"""${topic}"""\n\nBağımsız görüşünü yaz (DERİN MOD: 600-900 kelime yaz, kısa kesme; somut sayı, dosya, komut ve adım ver; varsayımlarını işaretle): önerin, en güçlü gerekçen, en büyük riskin. Son satıra "GÜVEN: <0-100>" yaz.`

export function reviewPrompt(topic: string, answers: readonly { label: string; text: string }[], round = 1): string {
  const body = answers.map(a => `### Görüş ${a.label}\n${a.text.trim()}`).join('\n\n')
  return [
    `Konseyin konusu:\n"""${topic}"""`,
    ...(round > 1 ? [`Bu ${round}. değerlendirme turu: aşağıdakiler bir önceki turun revize görüşleri. Uzlaşılanı tekrar etme; kalan anlaşmazlığa ve en zayıf varsayıma odaklan.`] : []),
    `Konsey üyelerinin anonim görüşleri (biri senin olabilir; kimin olduğu önemli değil):\n\n${body}`,
    'Görevin:',
    '1. Her görüşün en güçlü ve en zayıf yanını birer cümleyle yaz.',
    '2. "REVİZE GÖRÜŞ:" başlığıyla, diğerlerini gördükten sonraki görüşünü 250-450 kelimeyle yaz (fikrini değiştirdiysen nedenini söyle).',
    '3. "GÜVEN: <0-100>" satırı.',
    '4. En sonda tam bu biçimde sıralama (en iyiden kötüye, her görüş bir kez):',
    'FINAL RANKING:',
    ...answers.map((a, i) => `${i + 1}. Görüş ${a.label}`),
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
  const revs = reviews.map(r => `### ${r.name} değerlendirmesi\n${r.text.trim()}`).join('\n\n')
  const rank = ranking.length ? ranking.map((r, i) => `${i + 1}. ${r.name} (ort. sıra ${r.avg.toFixed(2)}, ${r.votes} oy)`).join('\n') : '(sıralama yok)'
  return [
    `Konseyin başkanısın. Konu:\n"""${topic}"""`,
    `## Aşama 1: bağımsız görüşler\n${ops}`,
    `## Aşama 2: anonim çapraz değerlendirmeler ve revize görüşler${rounds > 1 ? ` (${rounds} tur; burada son tur)` : ''}\n${revs || '(değerlendirme yok)'}`,
    `## Toplu sıralama (düşük = daha iyi)\n${rank}`,
    'Konseyin ortak kararını yaz. Çoğunluğa körü körüne uyma; gerekçesi güçlü azınlık görüşünü tart. Tam bu başlıklarla, toplam 800-1400 kelime; her başlığı doldur, kısa kesme:',
    '## Karar\n(tek paragraf, uygulanabilir)',
    '## Gerekçe\n(en çok 8 madde)',
    '## Ayrıntılar\n(konunun istediği tablolar, yol haritası, somut öneriler; konu istemiyorsa "Yok")',
    '## Karşı görüşler\n(kim neye itiraz etti, neden; yoksa "Yok")',
    '## Güven: <0-100>%\n(bir cümle: neden bu kadar)',
  ].join('\n\n')
}

// ---- parsing ----

const LABEL_RE = /G[öo]r[üu][şs]\s+([A-Z])\b/g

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
  const all = [...text.matchAll(/G[üu]ven[^0-9\n]{0,6}(\d{1,3})/gi)]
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

/** The REVİZE GÖRÜŞ paragraph of a review, for the transcript; the whole text when absent. */
export function revisedView(text: string): string {
  const m = text.match(/REV[İI]ZE G[ÖO]R[ÜU][ŞS]\s*:?\s*([\s\S]*?)(?:\n\s*G[ÜU]VEN|\n\s*FINAL RANKING|$)/i)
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
export const CLAUDE_MODELS = ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const

const isEffort = (v: unknown): v is Effort => typeof v === 'string' && (EFFORTS as readonly string[]).includes(v)
const isBlank = (v: unknown) => v === undefined || v === null || v === ''

/** Checks the tool's raw arguments; members as a list or one comma-separated string. */
export function validateOptions(raw: { minutes?: unknown; effort?: unknown; members?: unknown }): CouncilOptions | { error: string } {
  const out: CouncilOptions = {}
  if (!isBlank(raw.minutes)) {
    const n = Number(raw.minutes)
    if (!Number.isFinite(n) || n < MINUTES_MIN || n > MINUTES_MAX) return { error: `minutes ${MINUTES_MIN}-${MINUTES_MAX} arası olmalı (verilen: ${String(raw.minutes)})` }
    out.minutes = n
  }
  if (!isBlank(raw.effort)) {
    if (!isEffort(raw.effort)) return { error: `effort şunlardan biri olmalı: ${EFFORTS.join(', ')} (verilen: ${String(raw.effort)})` }
    out.effort = raw.effort
  }
  if (!isBlank(raw.members)) {
    const list = (Array.isArray(raw.members) ? raw.members.map(String) : String(raw.members).split(',')).map(s => s.trim()).filter(Boolean)
    if (list.length) out.members = list
  }
  return out
}

const FLAG: Record<string, 'minutes' | 'effort' | 'members'> = {
  '--dk': 'minutes',
  '--minutes': 'minutes',
  '--süre': 'minutes',
  '--sure': 'minutes',
  '--effort': 'effort',
  '--üyeler': 'members',
  '--uyeler': 'members',
  '--members': 'members',
}
const HELP_FLAGS = ['--yardım', '--yardim', '--help']

/** `/council [--dk N] [--effort L] [--uyeler a,b] <konu>`: flags lead, the rest is the topic. */
export function parseCouncilArgs(text: string): { topic: string; options: CouncilOptions } | { help: true } | { error: string } {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const raw: Record<string, string> = {}
  let i = 0
  while (i < words.length && words[i]!.startsWith('--')) {
    const flag = words[i]!.toLowerCase()
    if (HELP_FLAGS.includes(flag)) return { help: true }
    const key = FLAG[flag]
    if (!key) return { error: `bilinmeyen ayar: ${words[i]} (geçerli: --dk, --effort, --uyeler, --yardim)` }
    const value = words[i + 1]
    if (value === undefined || value.startsWith('--')) return { error: `${words[i]} için değer yok` }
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
    if (level !== undefined && !isEffort(level)) return { error: `${token}: effort şunlardan biri olmalı: ${EFFORTS.join(', ')}` }
    const member = resolveToken(name.toLowerCase(), config, catalog)
    if (!member) return { error: `bilinmeyen üye: ${name}. Mevcut: ${modelList(config, catalog)}` }
    if (!out.some(m => m.id === member.id)) out.push(level ? { ...member, effort: level } : member)
  }
  return out.length ? { members: out } : { error: 'üye listesi boş' }
}

/** Every name a meeting accepts, in full, for the tool description and /council help. */
export function modelList(config: readonly MemberConfig[], catalog: Catalog): string {
  const cfg = config.map(m => `${m.id}=${m.model}${m.chair ? ' (başkan)' : ''}`).join(', ')
  return `konfig üyeleri: ${cfg} · Claude: ${catalog.claude.join(', ')} · Codex ("codex" = ilki): ${catalog.codex.map(c => c.slug).join(', ') || '(liste okunamadı)'}`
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
  if (st.round > 0) parts.push(`tur ${st.round}`)
  if (st.budgetMs !== null && st.startedAt !== null) {
    const left = Math.max(0, st.budgetMs - (now - st.startedAt))
    const isLive = st.stage !== 'done' && st.stage !== 'failed'
    const mmss = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}`
    parts.push(isLive ? `kalan ${mmss} / ${st.budgetMs / 60000} dk` : `bütçe ${st.budgetMs / 60000} dk`)
  }
  if (st.effort) parts.push(`effort ${st.effort}`)
  return parts.length ? parts.join(' · ') : null
}
