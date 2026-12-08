// node --test runner/member.test.mjs  (the runner is plain Node; the mod test host cannot import node:*)
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pickCodexModel, pickLocalModel, sealPrompt } from './member.mjs'

test('pickCodexModel: listelenen en öncelikli; gizli atlanır; boş/bozuk önbellek null', () => {
  const cache = {
    models: [
      { slug: 'gizli', visibility: 'hide', priority: 0 },
      { slug: 'ikinci', visibility: 'list', priority: 5 },
      { slug: 'ilk', visibility: 'list', priority: 1, supported_reasoning_levels: [{ effort: 'high' }] },
    ],
  }
  assert.equal(pickCodexModel(cache), 'ilk')
  assert.equal(pickCodexModel({ models: [] }), null)
  assert.equal(pickCodexModel(undefined), null)
})

test('pickLocalModel: en çok parametre; gömme modeli atlanır; eşitlikte boyut; yoksa null', () => {
  const embed = { name: 'embed', size: 9, details: { parameter_size: '99B' }, capabilities: ['embedding'] }
  const tags = {
    models: [
      embed,
      { name: 'kucuk', size: 1, details: { parameter_size: '7B' } },
      { name: 'buyuk-a', size: 2, details: { parameter_size: '14.5B' }, capabilities: ['completion'] },
      { name: 'buyuk-b', size: 3, details: { parameter_size: '14.5B' } },
    ],
  }
  assert.equal(pickLocalModel(tags), 'buyuk-b')
  assert.equal(pickLocalModel({ models: [embed] }), null)
  assert.equal(pickLocalModel(null), null)
})

test('sealPrompt: Codex istemi dosya okuma yasağıyla sarılır', () => {
  const sealed = sealPrompt('Soru?')
  assert.match(sealed, /Dosya okuma/)
  assert.ok(sealed.endsWith('Soru?'))
})
