import { expect, test } from 'claude-code/testing'

import type { CouncilEvent, Seat } from '../types'
import type { Catalog, MemberConfig } from '../types'
import { CALL_CEILING_MS, EMPTY, MIN_CALL_MS, aggregate, apply, callTimeout, clockLine, isConverged, mapEffort, parseCouncilArgs, parseConfidence, parseEvents, parseRanking, pickChair, pickMembers, replay, revisedView, seatsFrom, shouldReview, validateOptions } from './councilLib'

const seat = (id: string, over: Partial<Seat> = {}): Seat => ({ id, name: id, provider: 'anthropic', model: 'm', isChair: false, status: 'waiting', note: null, ...over })

test('parseEvents skips torn and foreign lines', async () => {
  const text = ['{"t":1,"type":"stage","stage":"opinions"}', '{"t":2,"type":"sta', 'junk', '{"x":1}', ''].join('\n')
  expect(parseEvents(text)).toEqual([{ t: 1, type: 'stage', stage: 'opinions' }])
})

test('state machine: start → say → drop → result', async () => {
  const evs: CouncilEvent[] = [
    { t: 1, type: 'start', id: 'r1', topic: 'X or Y', seats: [seat('fable', { isChair: true }), seat('codex', { provider: 'openai' })] },
    { t: 2, type: 'stage', stage: 'opinions' },
    { t: 3, type: 'status', member: 'fable', status: 'thinking' },
    { t: 4, type: 'say', member: 'fable', stage: 'opinions', text: 'X' },
    { t: 5, type: 'status', member: 'codex', status: 'dropped', note: 'timeout' },
    { t: 6, type: 'result', markdown: '## Decision\nX', confidence: 80 },
  ]
  const st = evs.reduce(apply, EMPTY)
  expect(st.stage).toBe('done')
  expect(st.lines).toEqual([{ member: 'fable', stage: 'opinions', text: 'X' }])
  expect(st.seats.find(s => s.id === 'codex')).toMatchObject({ status: 'dropped', note: 'timeout' })
  expect(st.speaker).toBe(null)
  expect(st.confidence).toBe(80)
  // the JSONL log replays to the same state
  expect(replay(evs.map(e => JSON.stringify(e)).join('\n'))).toEqual(st)
})

test('a new start clears the previous meeting; error breaks it up', async () => {
  const a = apply(apply(EMPTY, { t: 1, type: 'start', id: 'a', topic: 'A', seats: [] }), { t: 2, type: 'say', member: 'x', stage: 'opinions', text: 'hi' })
  const b = apply(a, { t: 3, type: 'start', id: 'b', topic: 'B', seats: [] })
  expect(b.lines).toEqual([])
  expect(apply(b, { t: 4, type: 'error', reason: 'none' })).toMatchObject({ stage: 'failed', error: 'none' })
})

test('parseRanking: the FINAL RANKING list, else the labels in order', async () => {
  const text = 'Opinion A is strong, Opinion C is weak.\nFINAL RANKING:\n1. Opinion C\n2. Opinion A\n3. opinion B'
  expect(parseRanking(text, ['A', 'B', 'C'])).toEqual(['C', 'A', 'B'])
  expect(parseRanking('Opinion B is best, then Opinion A, there is no Opinion Z', ['A', 'B'])).toEqual(['B', 'A'])
})

test('aggregate sorts by average rank', async () => {
  const agg = aggregate([['A', 'B'], ['B', 'A'], ['A', 'B']], { A: 'fable', B: 'opus' })
  expect(agg.map(r => r.member)).toEqual(['fable', 'opus'])
  expect(agg[0]).toMatchObject({ votes: 3 })
  expect(Math.abs(agg[0]!.avg - 4 / 3) < 1e-9).toBe(true)
})

test('parseConfidence takes the last value and refuses one out of range', async () => {
  expect(parseConfidence('CONFIDENCE: 40\n...\n## Confidence: 75%')).toBe(75)
  expect(parseConfidence('confidence 250')).toBe(null)
  expect(parseConfidence('none')).toBe(null)
})

test('revisedView extracts the REVISED OPINION paragraph', async () => {
  expect(revisedView('critique\nREVISED OPINION: Y is better.\nCONFIDENCE: 70\nFINAL RANKING:')).toBe('Y is better.')
  expect(revisedView('plain text')).toBe('plain text')
})

test('seatsFrom marks an unreachable member absent, pickChair skips a dropped chair', async () => {
  const seats = seatsFrom(
    [
      { id: 'fable', name: 'Fable', provider: 'anthropic', via: 'model', model: 'fable', chair: true },
      { id: 'local', name: 'Local', provider: 'local', via: 'ollama', model: 'auto' },
      { id: 'opus', name: 'Opus', provider: 'anthropic', via: 'model', model: 'opus' },
    ],
    { fable: { model: 'fable' }, local: { model: null, reason: 'no local model' }, opus: { model: 'opus' } },
  )
  expect(seats[1]).toMatchObject({ status: 'absent', note: 'no local model' })
  expect(pickChair(seats)?.id).toBe('fable')
  expect(pickChair(seats.map(s => (s.id === 'fable' ? { ...s, status: 'dropped' as const } : s)))?.id).toBe('opus')
  expect(pickChair(seats.map(s => ({ ...s, status: 'dropped' as const })))).toBe(null)
})

const CONFIG: MemberConfig[] = [
  { id: 'astra', name: 'GPT Astra', provider: 'openai', via: 'codex', model: 'gpt-6-astra' },
  { id: 'fable', name: 'Fable 5.2', provider: 'anthropic', via: 'model', model: 'claude-fable-5-2', chair: true },
  { id: 'opus', name: 'Opus 5.5', provider: 'anthropic', via: 'model', model: 'claude-opus-5-5' },
]
const CATALOG: Catalog = {
  codex: [
    { slug: 'gpt-6.1-sol', levels: ['low', 'medium', 'high', 'xhigh', 'max'] },
    { slug: 'gpt-6-astra', levels: ['low', 'medium', 'high', 'xhigh', 'max'] },
    { slug: 'gpt-6-luna', levels: ['low', 'medium', 'high'] },
  ],
  claude: ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5'],
}

test('parseCouncilArgs: leading settings, the rest is the topic; errors and help', async () => {
  expect(parseCouncilArgs('--minutes 10 --effort xhigh --members astra,opus Monorepo or not?')).toEqual({ topic: 'Monorepo or not?', options: { minutes: 10, effort: 'xhigh', members: ['astra', 'opus'] } })
  expect(parseCouncilArgs('Topic with --minutes 5 inside')).toEqual({ topic: 'Topic with --minutes 5 inside', options: {} })
  expect(parseCouncilArgs('--min 45 X')).toMatchObject({ error: expect.stringContaining('1-30') })
  expect(parseCouncilArgs('--effort ultra X')).toMatchObject({ error: expect.stringContaining('effort') })
  expect(parseCouncilArgs('--speed 3 X')).toMatchObject({ error: expect.stringContaining('unknown setting') })
  expect(parseCouncilArgs('--minutes')).toMatchObject({ error: expect.stringContaining('no value') })
  expect(parseCouncilArgs('--help')).toEqual({ help: true })
})

test('validateOptions: tool arguments, members as a list or comma-separated text', async () => {
  expect(validateOptions({ minutes: 3, effort: 'low', members: ['astra', ' opus '] })).toEqual({ minutes: 3, effort: 'low', members: ['astra', 'opus'] })
  expect(validateOptions({ members: 'astra, fable' })).toEqual({ members: ['astra', 'fable'] })
  expect(validateOptions({ minutes: 0 })).toMatchObject({ error: expect.any(String) })
  expect(validateOptions({})).toEqual({})
})

test('mapEffort: the strongest level below when Codex does not support it', async () => {
  expect(mapEffort('xhigh', ['low', 'medium', 'high', 'xhigh', 'max'])).toBe('xhigh')
  expect(mapEffort('max', ['low', 'medium', 'high'])).toBe('high')
  expect(mapEffort('low', ['medium', 'high'])).toBe('medium')
  expect(mapEffort('high', [])).toBe('high')
})

test('pickMembers: config id/model, "codex", full name, part of a name, effort per member', async () => {
  const ok = (tokens: string[]) => {
    const r = pickMembers(tokens, CONFIG, CATALOG)
    if ('error' in r) throw new Error(r.error)
    return r.members
  }
  expect(ok(['astra', 'claude-opus-5-5']).map(m => m.id)).toEqual(['astra', 'opus'])
  // "codex" = the strongest listed one, seated as a guest when not in the config
  expect(ok(['codex'])[0]).toMatchObject({ id: 'gpt-6.1-sol', via: 'codex', model: 'gpt-6.1-sol' })
  expect(ok(['gpt-6-astra'])[0]?.id).toBe('astra')
  expect(ok(['luna:xhigh'])[0]).toMatchObject({ model: 'gpt-6-luna', via: 'codex', effort: 'xhigh' })
  expect(ok(['sonnet'])[0]).toMatchObject({ model: 'claude-sonnet-5-5', via: 'model', provider: 'anthropic' })
  expect(ok(['claude-haiku-5-5'])[0]).toMatchObject({ via: 'model', model: 'claude-haiku-5-5' })
  expect(ok(['fable', 'Fable']).length).toBe(1)
  expect(pickMembers(['gpt-9'], CONFIG, CATALOG)).toMatchObject({ error: expect.stringContaining('gpt-6-luna') })
  expect(pickMembers(['astra:ultra'], CONFIG, CATALOG)).toMatchObject({ error: expect.stringContaining('effort') })
})

test('round plan: one round without a budget; with one, while it fits, stopping once converged', async () => {
  const base = { budgetMs: null, elapsedMs: 0, lastRoundMs: 60_000, isConverged: false }
  expect(shouldReview({ ...base, round: 1 })).toBe(true)
  expect(shouldReview({ ...base, round: 2 })).toBe(false)
  const b = { ...base, budgetMs: 600_000 } // usable before the chair's reserve: 420 s
  expect(shouldReview({ ...b, round: 2, elapsedMs: 300_000, lastRoundMs: 100_000 })).toBe(true)
  expect(shouldReview({ ...b, round: 3, elapsedMs: 360_000, lastRoundMs: 100_000 })).toBe(false)
  expect(shouldReview({ ...b, round: 2, elapsedMs: 100_000, isConverged: true })).toBe(false)
  expect(shouldReview({ ...b, round: 5, elapsedMs: 0, lastRoundMs: 1 })).toBe(false)
  expect(isConverged([['A', 'B'], ['A', 'C']])).toBe(true)
  expect(isConverged([['A', 'B'], ['B', 'A']])).toBe(false)
  expect(isConverged([['A']])).toBe(false)
})

test('callTimeout: the ceiling without a budget; with one, what is left minus the synthesis share, within floor and ceiling', async () => {
  expect(callTimeout(null, 0, false)).toBe(CALL_CEILING_MS)
  expect(callTimeout(180_000, 0, false)).toBe(126_000)
  expect(callTimeout(180_000, 120_000, true)).toBe(60_000)
  expect(callTimeout(180_000, 179_000, true)).toBe(MIN_CALL_MS)
  expect(callTimeout(1_800_000, 0, false)).toBe(CALL_CEILING_MS)
})

test('start carries budget and effort, stage carries the round; clockLine shows the time left', async () => {
  const st = [
    { t: 1_000, type: 'start', id: 'r', topic: 'X', seats: [], budgetMs: 180_000, effort: 'low' },
    { t: 2_000, type: 'stage', stage: 'review', round: 2 },
    { t: 3_000, type: 'say', member: 'a', stage: 'review', text: 'y', round: 2 },
  ].reduce((s, e) => apply(s, e as Parameters<typeof apply>[1]), EMPTY)
  expect(st).toMatchObject({ round: 2, budgetMs: 180_000, startedAt: 1_000, effort: 'low' })
  expect(st.lines[0]?.round).toBe(2)
  expect(clockLine(st, 61_000)).toBe('round 2 · 2:00 left of 3 min · effort low')
  expect(clockLine(EMPTY, 0)).toBe(null)
})
