// llm-council: `/council <konu>` (or the model's convene tool) seats a council in this session and
// draws it live in a pane: a round table with the members, the speaker lit, the transcript below.
// Protocol (docs/KARARLAR.md): 1 independent opinions -> 2 anonymous cross-review round(s) + revised
// view + ranking -> 3 chair synthesis. Claude members go through $.model.complete (the session's own
// client); Codex and the local model through runner/member.mjs. Every step is one line in
// runs/<id>/events.jsonl. Nothing runs and no pane opens until a council is convened.
// Per-meeting settings (minutes, effort, members) are tool arguments or /council flags; no file is edited.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Catalog, CouncilOptions, CouncilEvent, Effort, MemberConfig, Seat } from '../types'
import {
  CALL_CEILING_MS,
  CLAUDE_MODELS,
  DEFAULT_EFFORT,
  EFFORTS,
  EMPTY,
  LABELS,
  MINUTES_MAX,
  MINUTES_MIN,
  STAGE_LABEL,
  SYSTEM,
  aggregate,
  apply,
  callTimeout,
  clockLine,
  isConverged,
  mapEffort,
  modelList,
  opinionPrompt,
  parseConfidence,
  parseCouncilArgs,
  parseRanking,
  pickChair,
  pickMembers,
  reviewPrompt,
  revisedView,
  seatsFrom,
  shouldReview,
  synthesisPrompt,
  validateOptions,
} from './councilLib'
import { COLOR, H, W, sceneSvg } from './scene'

type Api = EngineInterface

const PANE = 'llm-council'
const TITLE = 'Konsey · yuvarlak masa'
const DETECT_TIMEOUT_MS = 30_000
const MODELS_TIMEOUT_MS = 10_000
const MAX_TOKENS = 32000 // 8000 left Fable empty at high effort on long topics (14 Kas)
const TOOL = 'convene'
const LIVE_STAGES = new Set(['opinions', 'review', 'synthesis'])
const STOPPED = 'Kullanıcı durdurdu'

const council = atom({ plugin: 'llm-council', key: 'council' } as const, EMPTY)
const paneOpen = atom({ plugin: 'llm-council', key: 'paneOpen' } as const, false)

// Module variables start over on reload; a council in flight dies with the module, which is fine.
let isRunning = false
// how /council dur reaches the meeting in flight: the abort cuts Claude calls, the stop file the runners
let stopCtl: AbortController | null = null
let stopFile: string | null = null

type Reply = { ok: true; text: string } | { ok: false; reason: string }
type Meeting = { topic: string; members: MemberConfig[]; catalog: Catalog; effort: Effort; budgetMs: number | null }

async function loadMembers($: Api): Promise<MemberConfig[]> {
  const raw = await $.fs.read(`${$.plugin.root}/council.config.json`)
  const members = (JSON.parse(raw) as { members?: MemberConfig[] }).members ?? []
  if (!members.length) throw new Error('council.config.json içinde üye yok')
  return members
}

/** Codex models listed in ~/.codex/models_cache.json (via the runner) + the Claude names; never throws. */
async function loadCatalog($: Api): Promise<Catalog> {
  try {
    const r = await $.process.run(['node', `${$.plugin.root}/runner/member.mjs`, 'models'], { timeoutMs: MODELS_TIMEOUT_MS })
    return { codex: (JSON.parse(r.stdout) as Pick<Catalog, 'codex'>).codex ?? [], claude: CLAUDE_MODELS }
  } catch (err) {
    $.ui.log(`llm-council: Codex model listesi okunamadı: ${String(err)}`, { to: 'debug' })
    return { codex: [], claude: CLAUDE_MODELS }
  }
}

/** Resolves `model: "auto"` for codex/ollama members; a member that cannot be reached is seated as absent. */
async function resolveModels($: Api, members: readonly MemberConfig[]): Promise<Record<string, { model: string | null; reason?: string }>> {
  const needsDetect = members.some(m => m.via !== 'model' && m.model === 'auto')
  let found: { codex?: { model: string | null; reason?: string }; local?: { model: string | null; reason?: string } } = {}
  if (needsDetect) {
    try {
      const r = await $.process.run(['node', `${$.plugin.root}/runner/member.mjs`, 'detect'], { timeoutMs: DETECT_TIMEOUT_MS })
      found = JSON.parse(r.stdout)
    } catch (err) {
      found = { codex: { model: null, reason: 'tespit edilemedi' }, local: { model: null, reason: 'tespit edilemedi' } }
      $.ui.log(`llm-council: üye tespiti başarısız: ${String(err)}`, { to: 'debug' })
    }
  }
  const out: Record<string, { model: string | null; reason?: string }> = {}
  for (const m of members) {
    if (m.model !== 'auto') out[m.id] = { model: m.model }
    else if (m.via === 'codex') out[m.id] = found.codex ?? { model: null, reason: 'codex yok' }
    else if (m.via === 'ollama') out[m.id] = found.local ?? { model: null, reason: 'yerel model yok' }
    else out[m.id] = { model: m.model }
  }
  return out
}

async function ask($: Api, m: MemberConfig, model: string, prompt: string, effort: string, timeoutMs: number, signal: AbortSignal, stop: string): Promise<Reply> {
  try {
    if (m.via === 'model') {
      const call = () => $.model.complete({ model, system: SYSTEM, prompt, maxTokens: MAX_TOKENS, effort: effort as Effort, timeoutMs }, { signal })
      let r = await call()
      if (!r.isAnswered && r.reason === 'empty-reply') r = await call() // high effort can burn the budget on thinking; one retry
      return r.isAnswered ? { ok: true, text: r.text } : { ok: false, reason: r.reason }
    }
    const r = await $.process.run(['node', `${$.plugin.root}/runner/member.mjs`, 'ask', m.via, model, effort], { stdin: `${SYSTEM}\n\n${prompt}`, env: { COUNCIL_STOP: stop }, timeoutMs: Math.min(timeoutMs, CALL_CEILING_MS) })
    return r.exitCode === 0 && r.stdout.trim() ? { ok: true, text: r.stdout } : { ok: false, reason: (r.stderr || `çıkış ${r.exitCode}`).slice(0, 200) }
  } catch (err) {
    return { ok: false, reason: String(err).slice(0, 200) }
  }
}

async function runCouncil($: Api, meeting: Meeting, fromModel: boolean, signal: AbortSignal): Promise<void> {
  const { topic, members, catalog, budgetMs } = meeting
  const t0 = await $.clock.now()
  const id = new Date(t0).toISOString().replace(/[:.]/g, '-')
  const dir = `${$.plugin.root}/runs/${id}`
  const stop = `${dir}/stop`
  stopFile = stop
  const log: string[] = []
  const emit = async (ev: CouncilEvent) => {
    log.push(JSON.stringify(ev))
    await update($, council, st => apply(st, ev))
    await $.fs.write(`${dir}/events.jsonl`, `${log.join('\n')}\n`)
  }
  const now = () => $.clock.now()
  const elapsed = async () => (await now()) - t0
  // the member's own level, else the meeting's; Codex gets the nearest level its model offers
  const effortOf = (m: MemberConfig, model: string): string => {
    const level = m.effort ?? meeting.effort
    return m.via === 'codex' ? mapEffort(level, catalog.codex.find(c => c.slug === model)?.levels ?? []) : level
  }

  try {
    const resolved = await resolveModels($, members)
    await emit({ t: t0, type: 'start', id, topic, seats: seatsFrom(members, resolved), budgetMs, effort: meeting.effort })
    const seated = () => members.filter(m => resolved[m.id]?.model)
    const byId = new Map(members.map(m => [m.id, m]))
    const drop = async (m: MemberConfig, reason: string) => {
      resolved[m.id] = { model: null, reason }
      await emit({ t: await now(), type: 'status', member: m.id, status: 'dropped', note: reason })
    }
    const turn = async (m: MemberConfig, stage: 'opinions' | 'review' | 'synthesis', prompt: string, round?: number): Promise<string | null> => {
      if (signal.aborted) throw new Error(STOPPED)
      await emit({ t: await now(), type: 'status', member: m.id, status: 'thinking' })
      const model = resolved[m.id]!.model!
      const r = await ask($, m, model, prompt, effortOf(m, model), callTimeout(budgetMs, await elapsed(), stage === 'synthesis'), signal, stop)
      if (signal.aborted) throw new Error(STOPPED)
      if (!r.ok) {
        await drop(m, r.reason)
        return null
      }
      await emit({ t: await now(), type: 'say', member: m.id, stage, text: stage === 'review' ? revisedView(r.text) : r.text.trim(), ...(round ? { round } : {}) })
      await emit({ t: await now(), type: 'status', member: m.id, status: 'done' })
      return r.text
    }

    // 1 · independent opinions, all at once
    await emit({ t: await now(), type: 'stage', stage: 'opinions' })
    const firsts = await Promise.all(seated().map(async m => ({ m, text: await turn(m, 'opinions', opinionPrompt(topic)) })))
    const opinions = firsts.filter((o): o is { m: MemberConfig; text: string } => o.text !== null)
    if (!opinions.length) throw new Error('hiçbir üye görüş bildiremedi')

    // 2 · anonymous cross-review rounds (none with one voice: nothing to compare). Round 1 reviews the
    // opinions, each later round the last round's revised views, while the budget holds and views differ.
    let reviews: { m: MemberConfig; text: string }[] = []
    let ranking: { member: string; avg: number; votes: number }[] = []
    let views = opinions
    let round = 0
    let lastRoundMs = await elapsed()
    let converged = false
    while (views.length > 1 && shouldReview({ budgetMs, elapsedMs: await elapsed(), round: round + 1, lastRoundMs, isConverged: converged })) {
      round += 1
      const roundStart = await now()
      await emit({ t: roundStart, type: 'stage', stage: 'review', round })
      const labelled = views.map((o, i) => ({ label: LABELS.charAt(i), text: o.text, member: o.m.id }))
      const labelToMember = Object.fromEntries(labelled.map(l => [l.label, l.member]))
      const prompt = reviewPrompt(topic, labelled, round)
      const r = round
      const done = await Promise.all(views.filter(o => resolved[o.m.id]?.model).map(async o => ({ m: o.m, text: await turn(o.m, 'review', prompt, r) })))
      const fresh = done.filter((d): d is { m: MemberConfig; text: string } => d.text !== null)
      if (!fresh.length) break
      reviews = fresh
      const labels = labelled.map(l => l.label)
      const rankings = fresh.map(f => parseRanking(f.text, labels))
      ranking = aggregate(rankings, labelToMember)
      converged = isConverged(rankings)
      views = fresh.map(f => ({ m: f.m, text: revisedView(f.text) }))
      lastRoundMs = (await now()) - roundStart
    }

    // 3 · chair synthesis
    await emit({ t: await now(), type: 'stage', stage: 'synthesis' })
    const chairSeat = pickChair(seatsFrom(members, resolved).map(s => ({ ...s, status: resolved[s.id]?.model ? s.status : ('dropped' as const) })))
    const chair = chairSeat ? byId.get(chairSeat.id) : undefined
    if (!chair) throw new Error('başkan kalmadı')
    const name = (mid: string) => byId.get(mid)?.name ?? mid
    const final = await turn(
      chair,
      'synthesis',
      synthesisPrompt(
        topic,
        opinions.map(o => ({ name: o.m.name, text: o.text })),
        reviews.map(rv => ({ name: rv.m.name, text: rv.text })),
        ranking.map(rk => ({ ...rk, name: name(rk.member) })),
        Math.max(round, 1),
      ),
    )
    if (final === null) throw new Error(`başkan (${chair.name}) sentez yazamadı`)

    const confidence = parseConfidence(final)
    const voices = seatsFrom(members, resolved).map(s => `${s.name} (${s.model})`).join(', ')
    const rankLine = ranking.length ? `\n\nToplu sıralama: ${ranking.map(rk => `${name(rk.member)} ${rk.avg.toFixed(2)}`).join(' · ')}` : ''
    const budget = budgetMs ? ` · bütçe ${budgetMs / 60000} dk, süren ${Math.round((await elapsed()) / 1000)} sn` : ''
    const settings = `${round} değerlendirme turu · effort ${meeting.effort}${budget}${converged ? ' · görüşler yakınsadı' : ''}`
    const markdown = `# Konsey kararı\n\n**Konu:** ${topic}\n\n${final.trim()}\n\n---\nÜyeler: ${voices} · Başkan: ${chair.name}${rankLine}\n\n${settings}\n`
    await $.fs.write(`${dir}/result.md`, markdown)
    await emit({ t: await now(), type: 'result', markdown, confidence })
    $.ui.log(`Konsey kararı hazır (güven ${confidence ?? '?'}%): ${dir}/result.md`)
    if (fromModel) void $.prompt.submit({ text: `Konsey bitti. Karar dosyası: ${dir}/result.md\n\n${markdown}\n\nKullanıcıya kararı, karşı görüşleri ve güveni kısaca aktar.` })
  } catch (err) {
    await emit({ t: await now(), type: 'error', reason: signal.aborted ? STOPPED : String(err instanceof Error ? err.message : err) })
    if (signal.aborted) {
      await update($, council, () => EMPTY) // the log keeps the record; the table is cleared
      $.ui.log('Konsey durduruldu.')
    } else $.ui.log(`Konsey dağıldı: ${String(err)}`)
  }
}

/** Ends the meeting in flight: Claude calls abort, each runner sees the stop file and kills its model. */
async function stopCouncil($: Api): Promise<string> {
  if (!isRunning || !stopCtl) return 'Çalışan konsey yok.'
  stopCtl.abort()
  if (stopFile) await $.fs.write(stopFile, 'stop')
  return 'Konsey durduruluyor; üyeler kapatılıyor.'
}

/** Seats the meeting from its settings and starts it; an unknown member is refused before anything runs. */
async function convene($: Api, topic: string, options: CouncilOptions, fromModel: boolean): Promise<{ ok: boolean; text: string }> {
  if (isRunning) return { ok: false, text: 'Konsey zaten toplantıda; bitince yenisini başlat ya da /council dur.' }
  const config = await loadMembers($)
  const catalog = await loadCatalog($)
  const picked = options.members ? pickMembers(options.members, config, catalog) : { members: config }
  if ('error' in picked) return { ok: false, text: picked.error }
  const meeting: Meeting = { topic, members: picked.members, catalog, effort: options.effort ?? DEFAULT_EFFORT, budgetMs: options.minutes ? options.minutes * 60_000 : null }
  isRunning = true
  const ctl = new AbortController()
  stopCtl = ctl
  stopFile = null
  await update($, paneOpen, () => true)
  await $.ui.open({ id: PANE, title: TITLE })
  void runCouncil($, meeting, fromModel, ctl.signal).finally(() => {
    isRunning = false
    stopCtl = null
    stopFile = null
  })
  const who = meeting.members.map(m => `${m.name} (${m.model}${m.effort ? `, ${m.effort}` : ''})`).join(', ')
  const time = options.minutes ? `${options.minutes} dk bütçe` : 'bütçe yok (tek değerlendirme turu)'
  return { ok: true, text: `Konsey toplandı: "${topic}". Üyeler: ${who} · effort ${meeting.effort} · ${time}. Masayı sağdaki panelden canlı izle.` }
}

const SETTINGS_DOC = `Ayarlar toplantı başınadır; dosya düzenleme ve yeniden başlatma gerekmez. minutes (${MINUTES_MIN}-${MINUTES_MAX}): verilmezse tek çapraz-değerlendirme turu; verilirse bütçe kaldıkça ek tur, bütçe bitince ya da görüşler yakınsayınca başkan sentezi. effort (${EFFORTS.join('|')}, varsayılan ${DEFAULT_EFFORT}): Codex'e modelinin desteklediği en yakın düzeyle gider. members: konfig id ya da TAM model adı, isteğe bağlı ":effort" ile üye başına; konfig dışı model o toplantıya geçici üye olur; "codex" = listedeki ilk Codex modeli; verilmezse konfig üyeleri.`

async function helpText($: Api): Promise<string> {
  const list = modelList(await loadMembers($), await loadCatalog($))
  return `Kullanım: /council [--dk N] [--effort ${EFFORTS.join('|')}] [--uyeler a,b:xhigh] <konu> · /council dur: toplantıyı durdurur\n${SETTINGS_DOC}\nMevcut: ${list}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'council', description: 'LLM konseyi: /council <konu> · dur · --yardim' })
    const list = await loadMembers($)
      .then(async config => modelList(config, await loadCatalog($)))
      .catch(err => `(üye listesi okunamadı: ${String(err)})`)
    await $.tool.register({
      name: TOOL,
      description: `Bir konuyu LLM konseyine danış: bağımsız görüş, anonim çapraz değerlendirme turu/turları, başkan sentezi. Hemen döner; kullanıcı masayı sağdaki panelde canlı izler, karar bitince sana ayrı bir mesajla gelir. Yalnız kullanıcı konsey/council isterse çağır. ${SETTINGS_DOC} Mevcut modeller: ${list}`,
      inputSchema: {
        type: 'object',
        properties: {
          topic: { type: 'string', description: 'Tartışılacak soru ya da karar, bağlamıyla birlikte' },
          minutes: { type: 'number', minimum: MINUTES_MIN, maximum: MINUTES_MAX, description: 'Süre bütçesi (dakika). Verilmezse tek değerlendirme turu.' },
          effort: { type: 'string', enum: [...EFFORTS], description: `Üyelerin düşünme düzeyi; varsayılan ${DEFAULT_EFFORT}` },
          members: { type: 'array', items: { type: 'string' }, description: 'Üyeler: konfig id ya da tam model adı, isteğe bağlı ":effort" (ör. "gpt-6-astra", "opus:xhigh"). Verilmezse konfig üyeleri.' },
        },
        required: ['topic'],
      },
    })
    return started
  })

  on('command.run', { command: 'council' }, async ($, e) => {
    if (e.args.trim().toLowerCase() === 'dur') return { text: await stopCouncil($) }
    const parsed = parseCouncilArgs(e.args)
    if ('help' in parsed) return { text: await helpText($) }
    if ('error' in parsed) return { text: `${parsed.error}\n${await helpText($)}` }
    if (parsed.topic) return { text: (await convene($, parsed.topic, parsed.options, false)).text }
    if (e.args.trim()) return { text: `Konu yok.\n${await helpText($)}` }
    if (await read($, paneOpen)) {
      await $.ui.close({ id: PANE })
      await update($, paneOpen, () => false)
      return { text: 'Konsey masası kapandı.' }
    }
    await update($, paneOpen, () => true)
    await $.ui.open({ id: PANE, title: TITLE })
    return { text: 'Konsey masası açıldı. Yeni toplantı: /council <konu>; ayarlar: /council --yardim' }
  })

  on('tool.call', { tool: 'mcp__llm-council__convene' }, async ($, e) => {
    // MCP tool arguments sit beside `tool` on the event
    const args = e as unknown as { topic?: unknown; minutes?: unknown; effort?: unknown; members?: unknown }
    const topic = String(args.topic ?? '').trim()
    if (!topic) return { deny: 'topic boş' }
    const options = validateOptions(args)
    if ('error' in options) return { deny: options.error }
    const r = await convene($, topic, options, true)
    return r.ok ? { result: r.text } : { deny: r.text }
  }).catch(() => ({ deny: 'Konsey başlatılamadı; /council <konu> ile dene.' }))

  on('ui.close', async ($, e, next) => {
    const result = await next(e)
    if (e.id === PANE) await update($, paneOpen, () => false)
    return result
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const el = $.ui.resolve(e)
    const { Box, Text, Button } = el
    const st = await read($, council)
    const isGraphic = e.surface !== 'terminal' && 'Svg' in el
    const seatOf = (mid: string): Seat | undefined => st.seats.find(s => s.id === mid)
    const Md = 'Markdown' in el ? el.Markdown : null
    // the clock is read only when there is a budget to count down
    const clock = clockLine(st, st.budgetMs !== null ? await $.clock.now() : 0)
    return (
      <Box flexDirection="column" paddingX={1} gap={1}>
        <Box justifyContent="space-between">
          <Text bold color="claude">{st.topic ? `Konu: ${st.topic}` : 'LLM konseyi'}</Text>
          <Box gap={1}>
            <Text dimColor>{STAGE_LABEL[st.stage]}</Text>
            {LIVE_STAGES.has(st.stage) ? <Button key="council-stop" label="Durdur" onPress={() => void stopCouncil($)} /> : null}
          </Box>
        </Box>
        {clock ? <Text dimColor>{clock}</Text> : null}
        {isGraphic && 'Svg' in el ? (
          <el.Svg source={sceneSvg(st)} alt={`Yuvarlak masa: ${st.seats.map(s => `${s.name} ${s.status}`).join(', ') || 'boş'}`} width={W} height={H} isInteractive />
        ) : (
          <Text>{st.seats.map(s => `${s.id === st.speaker ? '▶' : '·'} ${s.name} [${s.status}]`).join('  ') || 'Masa boş: /council <konu>'}</Text>
        )}
        {st.error ? <Text color="error">{`Konsey dağıldı: ${st.error}`}</Text> : null}
        {st.result ? (
          <Box flexDirection="column" borderStyle="round" paddingX={1}>
            <Text bold color="success">{`Ortak karar · güven ${st.confidence ?? '?'}%`}</Text>
            {Md ? <Md text={st.result} /> : <Text>{st.result}</Text>}
          </Box>
        ) : null}
        {st.lines.length ? <Text bold>Konuşma dökümü</Text> : null}
        {[...st.lines].reverse().map((l, i) => {
          const s = seatOf(l.member)
          const color = s ? COLOR[s.provider] : undefined
          return (
            <Box key={`l${st.lines.length - i}`} flexDirection="column">
              <Text bold color={color}>{`${s?.name ?? l.member} · ${STAGE_LABEL[l.stage]}${l.round ? ` · tur ${l.round}` : ''}`}</Text>
              {Md ? <Md text={l.text} /> : <Text wrap="wrap">{l.text}</Text>}
            </Box>
          )
        })}
      </Box>
    )
  })
}
