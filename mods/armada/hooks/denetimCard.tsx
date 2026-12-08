// DENETİM hub section: closed shows the week line as its summary, open adds the month line and report paths. Pure; no $.
import type { Elements, RenderSurface } from 'claude-code'

import type { DenetimReport } from '../types'
import { summaryLine } from './denetim'
import { section } from './viz'

type El = Elements[RenderSurface]
type View = { week: DenetimReport; month: DenetimReport }

/** `paths` are shown only while open; `metrics` is the K1/K2 line (habits sessionMetricsLine). Nothing is drawn without a report. */
export function denetimBlock(el: El, view: View | null, isOpen: boolean, paths: readonly string[], onToggle: () => void, metrics: string | null = null) {
  if (!view) return null
  const { Text } = el
  return section(el, 'denetim', 'DENETİM', summaryLine(view.week).replace(/^DENETİM /, ''), isOpen, onToggle, [
    <Text key="denetim-month" dimColor>{summaryLine(view.month)}</Text>,
    ...(metrics ? [<Text key="denetim-metrics" dimColor>{metrics}</Text>] : []),
    ...paths.map(p => <Text key={`denetim:${p}`} dimColor wrap="truncate-start">{p}</Text>),
  ])
}
