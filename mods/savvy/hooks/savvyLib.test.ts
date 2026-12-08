import { expect, test } from 'claude-code/testing'

import { addTokens, applyStatuses, bandText, isOpus, mapStatus, modelFamily, modelMix, totalTokens, upsert, type SavvyAgent } from './savvyLib'

const ag = (id: string, model: string, status: SavvyAgent['status'] = 'çalışıyor', tokens = 0): SavvyAgent => ({
  id, description: `iş ${id}`, type: 'general-purpose', model, startedAt: 0, status, tokens,
})

test('mapStatus ve modelFamily', () => {
  expect(mapStatus('running')).toBe('çalışıyor')
  expect(mapStatus('waiting')).toBe('çalışıyor')
  expect(mapStatus('completed')).toBe('bitti')
  expect(mapStatus('idle')).toBe('bitti')
  expect(mapStatus('failed')).toBe('hata')
  expect(mapStatus('killed')).toBe('hata')
  expect(modelFamily('claude-sonnet-5-5')).toBe('sonnet')
  expect(modelFamily('Claude-Opus-4')).toBe('opus')
  expect(modelFamily('')).toBe('?')
  expect(isOpus(ag('a', 'claude-opus-4-7'))).toBe(true)
})

test('bandText: yalnız çalışanlar, model dağılımı, bin token', () => {
  const list = [ag('1', 'sonnet-x', 'çalışıyor', 12_000), ag('2', 'sonnet-y', 'çalışıyor', 8_000), ag('3', 'haiku', 'çalışıyor', 500), ag('4', 'opus', 'bitti', 90_000)]
  expect(bandText(list)).toBe('3 ajan çalışıyor · sonnet×2 haiku×1 · ~21 bin token')
  expect(bandText([ag('4', 'opus', 'bitti')])).toBeNull()
  expect(bandText([])).toBeNull()
  expect(modelMix([ag('1', 'haiku'), ag('2', 'opus')])).toBe('haiku×1 opus×1')
})

test('kayıt güncellemeleri', () => {
  const a = upsert([], ag('1', '?'))
  expect(upsert(a, { ...ag('1', 'sonnet'), tokens: 5 })).toHaveLength(1)
  expect(addTokens(a, '1', 100, 'claude-haiku')[0]).toMatchObject({ tokens: 100, model: 'claude-haiku' })
  expect(addTokens([ag('1', 'sonnet')], '1', 1, 'opus')[0]?.model).toBe('sonnet')
  expect(applyStatuses(a, [{ id: '1', status: 'completed' }])[0]?.status).toBe('bitti')
  expect(applyStatuses(a, [])[0]?.status).toBe('çalışıyor')
  expect(totalTokens({ input_tokens: 1, output_tokens: 2, cache_creation_input_tokens: 3 })).toBe(6)
})
