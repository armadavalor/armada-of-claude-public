import { expect, test } from 'claude-code/testing'

import { addTokens, applyStatuses, bandText, mapStatus, modelFamily, modelMix, totalTokens, upsert, type SavvyAgent } from './savvyLib'

const ag = (id: string, model: string, status: SavvyAgent['status'] = 'running', tokens = 0): SavvyAgent => ({
  id, description: `task ${id}`, type: 'general-purpose', model, startedAt: 0, status, tokens,
})

test('mapStatus and modelFamily', () => {
  expect(mapStatus('running')).toBe('running')
  expect(mapStatus('waiting')).toBe('running')
  expect(mapStatus('completed')).toBe('done')
  expect(mapStatus('idle')).toBe('done')
  expect(mapStatus('failed')).toBe('failed')
  expect(mapStatus('killed')).toBe('failed')
  expect(modelFamily('claude-sonnet-5-5')).toBe('sonnet')
  expect(modelFamily('Claude-Opus-4')).toBe('opus')
  expect(modelFamily('')).toBe('?')
})

test('bandText: running agents only, model mix, tokens in thousands', () => {
  const list = [ag('1', 'sonnet-x', 'running', 12_000), ag('2', 'sonnet-y', 'running', 8_000), ag('3', 'haiku', 'running', 500), ag('4', 'opus', 'done', 90_000)]
  expect(bandText(list)).toBe('3 agents running · sonnet×2 haiku×1 · ~21k tokens')
  expect(bandText([ag('4', 'opus', 'done')])).toBeNull()
  expect(bandText([])).toBeNull()
  expect(modelMix([ag('1', 'haiku'), ag('2', 'opus')])).toBe('haiku×1 opus×1')
})

test('record updates', () => {
  const a = upsert([], ag('1', '?'))
  expect(upsert(a, { ...ag('1', 'sonnet'), tokens: 5 })).toHaveLength(1)
  expect(addTokens(a, '1', 100, 'claude-haiku')[0]).toMatchObject({ tokens: 100, model: 'claude-haiku' })
  expect(addTokens([ag('1', 'sonnet')], '1', 1, 'opus')[0]?.model).toBe('sonnet')
  expect(applyStatuses(a, [{ id: '1', status: 'completed' }])[0]?.status).toBe('done')
  expect(applyStatuses(a, [])[0]?.status).toBe('running')
  expect(totalTokens({ input_tokens: 1, output_tokens: 2, cache_creation_input_tokens: 3 })).toBe(6)
})
