// node --test runner/member.test.mjs  (the runner is plain Node; the mod test host cannot import node:*)
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pickCodexModel, pickLocalModel, sealPrompt } from './member.mjs'

test('pickCodexModel: the highest-priority listed one; hidden ones are skipped; an empty or broken cache gives null', () => {
  const cache = {
    models: [
      { slug: 'hidden', visibility: 'hide', priority: 0 },
      { slug: 'second', visibility: 'list', priority: 5 },
      { slug: 'first', visibility: 'list', priority: 1, supported_reasoning_levels: [{ effort: 'high' }] },
    ],
  }
  assert.equal(pickCodexModel(cache), 'first')
  assert.equal(pickCodexModel({ models: [] }), null)
  assert.equal(pickCodexModel(undefined), null)
})

test('pickLocalModel: most parameters; embedding models are skipped; size breaks a tie; null when there is none', () => {
  const embed = { name: 'embed', size: 9, details: { parameter_size: '99B' }, capabilities: ['embedding'] }
  const tags = {
    models: [
      embed,
      { name: 'small', size: 1, details: { parameter_size: '7B' } },
      { name: 'large-a', size: 2, details: { parameter_size: '14.5B' }, capabilities: ['completion'] },
      { name: 'large-b', size: 3, details: { parameter_size: '14.5B' } },
    ],
  }
  assert.equal(pickLocalModel(tags), 'large-b')
  assert.equal(pickLocalModel({ models: [embed] }), null)
  assert.equal(pickLocalModel(null), null)
})

test('sealPrompt: the Codex prompt is wrapped with the ban on reading files', () => {
  const sealed = sealPrompt('Question?')
  assert.match(sealed, /Do not read files/)
  assert.ok(sealed.endsWith('Question?'))
})
