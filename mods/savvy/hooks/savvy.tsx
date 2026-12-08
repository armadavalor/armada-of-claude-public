// savvy: subagent panel. Tracks agents from agent.spawn, polls $.agent.list() for status.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { SavvyAgent } from './savvyLib'
import { OPUS_HINT, addTokens, applyStatuses, bandText, durationLabel, isOpus, modelFamily, totalTokens, upsert } from './savvyLib'

type Api = EngineInterface

const PANE = 'savvy'
const TITLE = 'Armada · Ajanlar'
const POLL_MS = 5_000
const KILO = 1000
const MAX_ROWS = 40

const agents = atom({ plugin: 'savvy', key: 'savvy' } as const, [])

const openPane = ($: Api) => $.ui.open({ id: PANE, title: TITLE })

/** Brings statuses in line with the engine; skipped while nothing runs. */
async function syncStatuses($: Api): Promise<void> {
  const current = await read($, agents)
  if (!current.some(a => a.status === 'çalışıyor')) return
  try {
    const list = await $.agent.list()
    await update($, agents, all => applyStatuses(all, list))
  } catch {
    // a failed poll keeps the last known statuses
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    $.clock.every(POLL_MS, () => void syncStatuses($))
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    if ('deny' in result && result.deny) return result
    const id = 'agentId' in result ? result.agentId : undefined
    if (!id) return result
    const entry: SavvyAgent = {
      id, description: e.description, type: e.subagentType, model: result.model || e.model || e.parentModel || '?',
      startedAt: await $.clock.now(), status: 'çalışıyor', tokens: 0,
    }
    await update($, agents, all => upsert(all, entry))
    return result
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (!e.agentId || !e.usage) return result
    const id = e.agentId
    const usage = e.usage
    await update($, agents, all => addTokens(all, id, totalTokens(usage), usage.model))
    await syncStatuses($)
    return result
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const text = bandText(await read($, agents))
    if (!text || e.props.hasSurvey) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const mine = (
      <Box key="savvy" gap={1}>
        <Text wrap="truncate-end">{text}</Text>
        <Button key="panel" label="Panel" onPress={() => openPane($)} />
      </Box>
    )
    // AbovePrompt is one band: stack under/over the other mods' rows instead of hiding them.
    const below = await next(e)
    return below ? <Box flexDirection="column">{mine}{below}</Box> : mine
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const all = await read($, agents)
    const now = await $.clock.now()
    const hasOpus = all.some(isOpus)
    const rows = [...all].reverse().slice(0, MAX_ROWS)
    return (
      <Box flexDirection="column" paddingX={1}>
        <Text bold>{`Ajanlar (${all.length})`}</Text>
        {rows.length === 0 ? <Text dimColor>Bu oturumda ajan yok.</Text> : null}
        {rows.map(a => (
          <Text key={a.id} wrap="truncate-end" color={isOpus(a) ? 'warning' : undefined} dimColor={a.status !== 'çalışıyor' && !isOpus(a)}>
            {`${a.status === 'çalışıyor' ? '●' : a.status === 'hata' ? '✗' : '✓'} ${a.description || a.type} · ${a.type} · ${modelFamily(a.model)} · ${a.status} · ${durationLabel(now - a.startedAt)} · ~${Math.round(a.tokens / KILO)} bin token`}
          </Text>
        ))}
        {hasOpus ? <Text color="warning">{OPUS_HINT}</Text> : null}
      </Box>
    )
  })
}
