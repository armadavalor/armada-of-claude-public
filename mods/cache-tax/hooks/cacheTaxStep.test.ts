import { expect, test } from 'claude-code/testing'

const NOW = 1_800_000_000_000
const SEEDED = { lastTurnAt: NOW - 50 * 60_000, tokens: 80_000, warnedAt: NOW - 60_000, tick: 0, keepWarm: false, pings: 0, pingPending: false }
const STEP = { turnId: 't1', index: 3, model: 'claude-opus-5-5', messageCount: 12 }

// Every model request re-reads the cache, so a long or interrupted turn must not let the countdown run out.
for (const [name, agentId, expected] of [
  ['main loop step restarts the countdown', undefined, 1],
  ['subagent step leaves it alone', 'agent-1', 0],
] as const) {
  test(name, async ($, on) => {
    const written: Array<typeof SEEDED> = []
    on('clock.now', () => ({ value: NOW }))
    on('state.get', { plugin: 'cache-tax' }, ($, e, next) =>
      e.key === 'cacheTax' ? { value: { value: SEEDED, version: 1 } } : next(e),
    )
    // Answered here, not passed on: the seeded state.get would otherwise read as a version conflict on every retry.
    on('state.set', { plugin: 'cache-tax' }, ($, e, next) => {
      if (e.key !== 'cacheTax') return next(e)
      written.push(e.value as typeof SEEDED)
      return { value: { isSet: true, version: 2 } }
    })
    on('turn.step', async function* (_$, e) {
      return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
    })
    const stream = $.turn.step({ ...STEP, agentId })
    for await (const _chunk of stream) void _chunk
    expect(written.length).toBe(expected)
    if (expected) expect(written[0]).toEqual({ ...SEEDED, lastTurnAt: NOW, warnedAt: 0 })
  })
}
