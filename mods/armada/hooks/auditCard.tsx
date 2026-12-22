// Audit hub section: closed shows the week line as its summary, open adds the month line and report paths. Pure; no $.
import type { Elements, RenderSurface } from 'claude-code'

import type { AuditReport } from '../types'
import { summaryLine } from './audit'
import { section } from './viz'

type El = Elements[RenderSurface]
type View = { week: AuditReport; month: AuditReport }

/** The report's summary line without its own title: the section already carries it. */
const plain = (r: AuditReport) => summaryLine(r).replace(/^AUDIT /, '')

/** `paths` are shown only while open; `metrics` is the K1/K2 line (habits sessionMetricsLine). Nothing is drawn without a report. */
export function auditBlock(el: El, view: View | null, isOpen: boolean, paths: readonly string[], onToggle: () => void, metrics: string | null = null) {
  if (!view) return null
  const { Text } = el
  return section(el, 'audit', 'Audit', plain(view.week), isOpen, onToggle, [
    <Text key="audit-month" dimColor>{plain(view.month)}</Text>,
    ...(metrics ? [<Text key="audit-metrics" dimColor>{metrics}</Text>] : []),
    ...paths.map(p => <Text key={`audit:${p}`} dimColor wrap="truncate-start">{p}</Text>),
  ])
}
