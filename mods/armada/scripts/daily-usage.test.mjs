// node --test scripts/
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { addClaudeDays, addClaudeTranscript, addCodexDays, codexSession, collect, dailySeries, lastDays, localDate } from './daily-usage.mjs'

const DAY = '2026-10-19'
const noon = `${DAY}T12:00:00`
const iso = local => new Date(local).toISOString()
const empty = { id: 's', title: '', project: '', model: '', input: 0, cacheWrite: 0, cacheRead: 0, output: 0, total: 0, lastAt: 0 }

const assistant = (id, at, usage, model = 'claude-opus-5-5') => JSON.stringify({
  type: 'assistant', timestamp: iso(at), message: { id, model, usage },
})

test('Claude: counts each message once, skips other days, takes the title', () => {
  const u = { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 50, output_tokens_details: { thinking_tokens: 9 } }
  const text = [
    JSON.stringify({ type: 'custom-title', customTitle: 'Panel work' }),
    assistant('m1', noon, u),
    assistant('m1', noon, u),
    assistant('m2', '2026-10-18T12:00:00', u),
    assistant('m3', `${DAY}T13:00:00`, { input_tokens: 1, output_tokens: 1 }, 'claude-sonnet-5-5'),
    'not json',
  ].join('\n')
  const s = addClaudeTranscript(text, DAY, empty, new Set())
  assert.equal(s.title, 'Panel work')
  assert.equal(s.input, 3)
  assert.equal(s.cacheRead, 1000)
  assert.equal(s.output, 51)
  assert.equal(s.total, 1154)
  assert.equal(s.model, 'claude-sonnet-5-5')
})

test('Codex: today minus the running total before midnight', () => {
  const tc = (at, input, cached, output) => JSON.stringify({
    timestamp: iso(at), type: 'event_msg',
    payload: { type: 'token_count', info: { total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output, total_tokens: input + output } } },
  })
  const text = [
    JSON.stringify({ timestamp: iso('2026-10-18T23:00:00'), type: 'session_meta', payload: { cwd: 'C:/dev/Game' } }),
    JSON.stringify({ timestamp: iso('2026-10-18T23:00:00'), type: 'event_msg', payload: { type: 'user_message', message: 'write the tests\ndetails' } }),
    tc('2026-10-18T23:30:00', 1000, 400, 100),
    tc(noon, 3000, 1400, 300),
  ].join('\n')
  const s = codexSession(text, DAY, 'x')
  assert.equal(s.project, 'Game')
  assert.equal(s.title, 'write the tests')
  assert.equal(s.cacheRead, 1000)
  assert.equal(s.input, 1000)
  assert.equal(s.output, 200)
  assert.equal(s.total, 2200)
  assert.equal(codexSession(tc('2026-10-18T10:00:00', 1, 0, 1), DAY, 'y'), null)
})

const WEEK = { from: '2026-10-19', to: '2026-10-25' }

test('range: Claude counts every day inside {from, to}, nothing outside', () => {
  const u = { input_tokens: 1, output_tokens: 1 }
  const text = [
    assistant('a', '2026-10-18T23:00:00', u),
    assistant('b', noon, u),
    assistant('c', '2026-10-25T22:00:00', u),
    assistant('d', '2026-10-26T01:00:00', u),
  ].join('\n')
  assert.equal(addClaudeTranscript(text, WEEK, empty, new Set()).total, 4)
})

test('range: Codex diff spans the range and keeps the full cwd', () => {
  const tc = (at, total) => JSON.stringify({
    timestamp: iso(at), type: 'event_msg',
    payload: { type: 'token_count', info: { total_token_usage: { input_tokens: total, output_tokens: 0, total_tokens: total } } },
  })
  const text = [
    JSON.stringify({ timestamp: iso('2026-10-18T23:00:00'), type: 'session_meta', payload: { cwd: 'C:\\dev\\myapp\\web' } }),
    tc('2026-10-18T23:30:00', 100),
    tc('2026-10-20T10:00:00', 500),
    tc('2026-10-24T10:00:00', 900),
  ].join('\n')
  const s = codexSession(text, WEEK, 'r')
  assert.equal(s.total, 800)
  assert.equal(s.project, 'web')
  assert.equal(s.cwd, 'C:\\dev\\myapp\\web')
})

test('collect: Claude sessions carry the transcript cwd', () => {
  const root = mkdtempSync(join(tmpdir(), 'armada-usage-'))
  try {
    const dir = join(root, 'claude', 'C--dev-myapp')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'abc.jsonl'), [
      JSON.stringify({ type: 'user', cwd: 'C:\\dev\\myapp' }),
      assistant('m', `${localDate(Date.now())}T12:00:00`, { input_tokens: 5, output_tokens: 5 }),
    ].join('\n'))
    const today = localDate(Date.now())
    const out = collect({ from: today, to: today }, { claudeRoot: join(root, 'claude'), codexRoot: join(root, 'codex') })
    assert.equal(out.date, `${today}..${today}`)
    const [s] = out.providers[0].sessions
    assert.equal(s.project, 'myapp')
    assert.equal(s.cwd, 'C:\\dev\\myapp')
    assert.equal(s.total, 10)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('series: lastDays ends today, oldest first', () => {
  assert.deepEqual(lastDays(Date.parse('2026-10-23T08:00:00'), 3), ['2026-10-21', '2026-10-22', '2026-10-23'])
})

test('series: Claude tokens land on their own day, each message once', () => {
  const u = { input_tokens: 1, cache_read_input_tokens: 10, output_tokens: 4 }
  const totals = new Map()
  addClaudeDays([
    assistant('a', '2026-10-18T09:00:00', u),
    assistant('a', '2026-10-18T09:00:00', u),
    assistant('b', '2026-10-19T09:00:00', u),
    assistant('c', '2026-10-19T10:00:00', u),
    'not json',
  ].join('\n'), new Set(), totals)
  assert.equal(totals.get('2026-10-18'), 15)
  assert.equal(totals.get('2026-10-19'), 30)
})

test('series: Codex day use is the last total minus the day before, even across a quiet day', () => {
  const tc = (at, total) => JSON.stringify({
    timestamp: iso(at), type: 'event_msg',
    payload: { type: 'token_count', info: { total_token_usage: { total_tokens: total } } },
  })
  const totals = new Map([['2026-10-19', 5]])
  addCodexDays([tc('2026-10-18T10:00:00', 100), tc('2026-10-19T10:00:00', 250), tc('2026-10-19T11:00:00', 300), tc('2026-10-22T10:00:00', 360)].join('\n'), totals)
  assert.equal(totals.get('2026-10-18'), 100)
  assert.equal(totals.get('2026-10-19'), 5 + 200)
  assert.equal(totals.get('2026-10-22'), 60)
})

test('series: dailySeries zero-fills days with no use', () => {
  const root = mkdtempSync(join(tmpdir(), 'armada-series-'))
  try {
    const dir = join(root, 'claude', 'C--dev-x')
    mkdirSync(dir, { recursive: true })
    const today = localDate(Date.now())
    writeFileSync(join(dir, 's.jsonl'), assistant('m', `${today}T12:00:00`, { input_tokens: 7, output_tokens: 3 }))
    const { days } = dailySeries(3, Date.now(), { claudeRoot: join(root, 'claude'), codexRoot: join(root, 'codex') })
    assert.equal(days.length, 3)
    assert.deepEqual(days.map(d => d.total), [0, 0, 10])
    assert.equal(days[2].date, today)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
