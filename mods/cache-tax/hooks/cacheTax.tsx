// cacheTax: prompt-cache cold warning + optional per-session keep-warm (not persisted: child sessions must not inherit it). Deterministic, no model calls of its own.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { MAX_WARM_PINGS, WARM_PING_TEXT, blockMessage, cacheBand, isAutomatedPrompt, shouldBlockSubmit, shouldPing, warmLabel } from './cacheTaxLib'
import { withBar } from './bar'

const TICK_MS = 60_000
const INITIAL = { lastTurnAt: 0, tokens: 0, warnedAt: 0, tick: 0, keepWarm: false, pings: 0, pingPending: false }
const cache = atom({ plugin: 'cache-tax', key: 'cacheTax' } as const, INITIAL)

/** Armada tempo switch: while <config>/armada/tempo-off exists, BRAKE does not count (same check as armada's io.ts). */
async function isTempoOff($: EngineInterface): Promise<boolean> {
  const config = await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)
  const home = config ? undefined : ((await $.env.get('USERPROFILE').catch(() => undefined)) ?? (await $.env.get('HOME').catch(() => undefined)))
  const dir = config || (home ? `${home}/.claude` : '')
  return dir ? $.fs.exists(`${dir}/armada/tempo-off`).catch(() => false) : false
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // The countdown is time-driven: bump a tick so AbovePrompt redraws, and refresh the cache when asked to.
    $.clock.every(TICK_MS, async () => {
      await update($, cache, s => ({ ...s, tick: s.tick + 1 }))
      const s = await read($, cache)
      const now = await $.clock.now()
      const facts = { keepWarm: s.keepWarm, lastTurnAt: s.lastTurnAt, now, pings: s.pings, pingPending: s.pingPending }
      if (!shouldPing(facts)) return
      const usage = await $.session.usage().catch(() => null)
      if (!shouldPing({ ...facts, rateLimits: usage?.rateLimits, tempoOff: await isTempoOff($) })) return
      await update($, cache, c => ({ ...c, pingPending: true }))
      void $.prompt.submit({ text: WARM_PING_TEXT })
    })
    return next(e)
  })

  // Every main-loop model request re-reads the cache: restart the countdown here, so long or interrupted turns stay warm.
  on('turn.step', async function* ($, e, next) {
    if (!e.agentId) {
      const now = await $.clock.now()
      await update($, cache, s => ({ ...s, lastTurnAt: now, warnedAt: 0 })).catch(() => undefined)
    }
    return yield* next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId || e.isAborted) return result
    const now = await $.clock.now()
    const usage = await $.session.usage().catch(() => null)
    const before = await read($, cache)
    const pings = before.pingPending ? before.pings + 1 : 0
    // Cap reached: switch keep-warm off so an abandoned session stops spending.
    const keepWarm = before.keepWarm && pings < MAX_WARM_PINGS
    await update($, cache, s => ({
      ...s,
      lastTurnAt: now,
      tokens: usage?.context.tokens ?? s.tokens,
      warnedAt: 0,
      pings,
      pingPending: false,
      keepWarm,
    }))
    return result
  }).catch(($, e, next) => next(e))

  // Blocks only the person's first submit after the cache went cold; the same message again passes.
  on('prompt.submit', async ($, e, next) => {
    if (isAutomatedPrompt(e.origin?.kind, e.text)) return next(e)
    const s = await read($, cache)
    const now = await $.clock.now()
    if (!shouldBlockSubmit({ text: e.text, lastTurnAt: s.lastTurnAt, now, tokens: s.tokens, warnedAt: s.warnedAt })) return next(e)
    await update($, cache, c => ({ ...c, warnedAt: now }))
    return { drop: blockMessage(s.tokens) }
  }).catch(($, e, next) => next(e))

  // cache-tax's own band row (2.1.32x asks AbovePrompt per plugin); keep-warm shows even before the first turn.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const below = await next(e)
    if (e.props.hasSurvey) return below
    const s = await read($, cache)
    const band = cacheBand(s.lastTurnAt, await $.clock.now(), s.tokens)
    const { Box, Text, Button } = $.ui.resolve(e)
    const toggle = async () => {
      const keepWarm = !(await read($, cache)).keepWarm
      await update($, cache, c => ({ ...c, keepWarm, pings: 0 }))
      $.ui.toast(keepWarm ? 'Keep warm is on: a short refresh turn after ~55 min idle (3 at most).' : 'Keep warm is off.')
    }
    const mine = (
      <Box key="cache-tax" flexDirection="row" gap={2} alignItems="center">
        <Text wrap="truncate-end" dimColor={band?.tone !== 'warning'} color={band?.tone === 'warning' ? 'warning' : undefined}>
          {band?.text ?? 'cache'}
        </Text>
        <Box flexDirection="row" gap={1} alignItems="center">
          <Text dimColor>Keep warm:</Text>
          <Button key="keep-warm" label={warmLabel(s.keepWarm, s.pings)} variant={s.keepWarm ? 'primary' : undefined} onPress={toggle} />
        </Box>
      </Box>
    )
    return withBar(below, mine, 'left') as never
  }).catch(($, e, next) => next(e))
}
