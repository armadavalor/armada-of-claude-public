// The hub's cards. Pure: no engine ($) access, so they can live outside register.tsx.
// Off the terminal a `round` Box is a rounded card and an Svg is a picture; the terminal has neither, so it gets plain rows.
import type { Color, Elements, RenderSurface } from 'claude-code'

import type { DaySpend, AuditReport, ProjectRow, QuotaRow, QuotaWindow, UsageProvider, UsageSession } from '../types'
import { summaryLine } from './audit'
import { type Suggestion, type Tempo, WEEKDAYS, tempoLabel } from './habits'
import { HELP_FLOW, HELP_GROUPS, type HelpGroup, type HelpItem } from './help'
import { type IconName, MUTED, RING_PX, SPARK_PX, TONE_COLOR, badgeSource, brandOf, brandSource, iconSource, ringSource, sparkSource } from './icons'
import { CLI_PROVIDER, fmtTokens, isKitBehind, kitLines, kitSyncable, kitVersionLabel, providerTotal, quotaTitle, relTime, untilTime } from './lib'
import type { KitStatus, SkillRow } from './lib'
import { type Tone, isWeekly, shortModel, sparkBlocks, tempoTone, windowTone } from './viz'

export type El = Elements[RenderSurface]
/** `width` is the room for the cards, in cells; `isGraphic` surfaces draw Svg and rounded cards. */
export type Layout = { readonly width: number; readonly isGraphic: boolean }

const WIDTH_MIN = 24
const PANE_PADDING = 2
/** Below this the side details go and the tools take two rows. */
const NARROW = 46

export const layoutOf = (columns: number, isGraphic: boolean): Layout => ({ width: Math.max(WIDTH_MIN, columns - PANE_PADDING), isGraphic })
const isNarrow = (l: Layout) => l.width < NARROW

const CARD_FILL: Color = 'userMessageBackground'
const TOOL_FILL: Color = 'userMessageBackgroundHover'
const TONE_FILL: Record<Tone, string> = { success: 'rgba(124,196,154,0.16)', warning: 'rgba(227,176,79,0.18)', error: 'rgba(224,122,99,0.2)' }
/** One share of a row: equal parts whatever they hold. */
const SHARE = { flexGrow: 1, flexShrink: 1, width: '0%', minWidth: 0 } as const

const pct = (n: number) => `${Math.round(n)}%`

function card(el: El, l: Layout, key: string, body: unknown, extra: Record<string, unknown> = {}) {
  const { Box } = el
  const look = l.isGraphic ? { backgroundColor: CARD_FILL } : { paddingX: 1 }
  return <Box key={`card:${key}`} flexDirection="column" borderStyle="round" rowGap={l.isGraphic ? 1 : 0} {...look} {...extra}>{body as never}</Box>
}

/** A picture where the surface has pictures; nothing on the terminal, whose table lists Svg but draws nothing for it. */
function picture(el: El, l: Layout, source: string, size: number, alt = '') {
  const Svg = l.isGraphic && 'Svg' in el ? el.Svg : null
  return Svg ? <Svg source={source} alt={alt} width={size} height={size} /> : null
}
const icon = (el: El, l: Layout, name: IconName, color: string = MUTED, size = 16) => picture(el, l, iconSource(name, color), size)

function pill(el: El, l: Layout, text: string, tone: Tone) {
  const { Box, Text } = el
  if (!l.isGraphic) return <Text color={tone}>{text}</Text>
  return (
    <Box borderStyle="round" borderColor={TONE_FILL[tone]} backgroundColor={TONE_FILL[tone]} padding={0} paddingX={1} flexShrink={0}>
      <Text size="caption" weight="medium" color={tone} wrap="clip">{text}</Text>
    </Box>
  )
}

function heading(el: El, text: string) {
  const { Text } = el
  return <Text size="heading" weight="semibold" wrap="end">{text}</Text>
}

/** A thin rounded level; any use shows. */
function level(el: El, l: Layout, percent: number, color: string) {
  const { Box } = el
  const fill = `${Math.min(100, Math.max(percent > 0 ? 3 : 0, Math.round(percent)))}%`
  const round = (c: string) => (l.isGraphic ? { borderStyle: 'round', borderColor: c, padding: 0 } : {})
  return (
    <Box height={l.isGraphic ? 0.35 : 1} width="100%" backgroundColor="promptBorder" overflow="hidden" {...round('rgba(0,0,0,0)')}>
      {percent > 0 ? <Box width={fill} height="100%" backgroundColor={color} {...round(color)} /> : null}
    </Box>
  )
}

// --- header

export type Head = { readonly kit: KitStatus | null; readonly state: string }

/** Name and version (amber when the kit moved on), then the data's age and refresh. Without `onRefresh` nothing is pressable. */
export function header(el: El, l: Layout, head: Head, onRefresh: (() => void) | null) {
  const { Box, Text, Button } = el
  const version = kitVersionLabel(head.kit)
  return (
    <Box key="header" justifyContent="space-between" alignItems="center" columnGap={2}>
      <Box alignItems="center" columnGap={1}>
        <Text size="title" weight="semibold" wrap="clip">armada of Claude</Text>
        {version ? pill(el, l, version, isKitBehind(head.kit) ? 'warning' : 'success') : null}
      </Box>
      {onRefresh ? (
        <Box alignItems="center" columnGap={1}>
          {l.isGraphic && isNarrow(l) ? null : <Text size="caption" dimColor wrap="end">{head.state}</Text>}
          {l.isGraphic
            ? <Button key="refresh" plain label="refresh" onPress={onRefresh}><Box borderStyle="round" padding={0.5} paddingX={0.7} backgroundColor={TOOL_FILL}>{icon(el, l, 'refresh')}</Box></Button>
            : <Button key="refresh" hotkey="r" plain label="refresh" onPress={onRefresh} />}
        </Box>
      ) : null}
    </Box>
  )
}

// --- quota

const CARD_GAP = 1
/** A card narrower than this puts the ring above its text. */
const RING_BESIDE_MIN = 30
/** Narrower than this and the cards stack instead of sharing the row. */
const SHARE_MIN = 19
/** A lone card this wide sets its two windows side by side. */
const SOLO_WIDE = 52

export type QuotaShape = { readonly isStacked: boolean; readonly isRingAbove: boolean; readonly isSpread: boolean }

/** How `count` provider cards share the width: one fills it, two halve it, three split it in thirds; too narrow, they stack. */
export function quotaShape(count: number, l: Layout): QuotaShape {
  const cells = Math.floor((l.width - CARD_GAP * (count - 1)) / Math.max(1, count))
  const isStacked = count > 1 && cells < SHARE_MIN
  const own = isStacked ? l.width : cells
  return { isStacked, isRingAbove: own < RING_BESIDE_MIN, isSpread: count === 1 && own >= SOLO_WIDE }
}

/** When a window resets: the time left, and on the weekly one the local day and hour before it. */
export function resetText(w: QuotaWindow, now: number): string {
  if (w.resetsAt === null) return 'reset time unknown'
  const left = untilTime(w.resetsAt, now).replace(/^in (.*)$/, '$1 left')
  if (!isWeekly(w)) return left
  // Resets arrive a hair before the hour (08:59:59.9): round to the minute.
  const at = new Date(Math.round(w.resetsAt / 60_000) * 60_000)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${WEEKDAYS[at.getDay()]} ${two(at.getHours())}:${two(at.getMinutes())} · ${left}`
}

function whenLine(el: El, w: QuotaWindow, now: number) {
  const { Text } = el
  return <Text size="caption" dimColor>{resetText(w, now)}</Text>
}

const windowName = (w: QuotaWindow) => (w.label === 'weekly' ? 'Week' : w.label)

function quotaCard(el: El, l: Layout, q: QuotaRow, now: number, shape: QuotaShape, tempo: Tempo | null, tempoOff: boolean) {
  const { Box, Text } = el
  const accent = brandOf(q.provider).color
  const colorOf = (w: QuotaWindow) => {
    const tone = windowTone(w, now, tempoOff)
    return tone === 'success' ? accent : TONE_COLOR[tone]
  }
  const [main, ...rest] = q.windows
  const name = <Box key="name" alignItems="center" columnGap={1}>{picture(el, l, brandSource(q.provider), 18)}{heading(el, quotaTitle(q))}</Box>
  if (!main) return card(el, l, `quota:${q.provider}`, [name, <Text key="missing" dimColor>{q.missing ?? ''}</Text>], shape.isStacked ? {} : SHARE)
  const isAbove = shape.isRingAbove && l.isGraphic
  const ring = l.isGraphic ? (
    <Box flexShrink={0}>
      {picture(el, l, ringSource(main.percentUsed, colorOf(main)), RING_PX, `${q.provider} ${main.label}: ${pct(main.percentUsed)} used`)}
      <Box position="absolute" top={0} bottom={0} left={0} right={0} alignItems="center" justifyContent="center">
        <Text size="title" weight="semibold" tabular wrap="clip">{pct(main.percentUsed)}</Text>
      </Box>
    </Box>
  ) : <Text bold color={colorOf(main)}>{pct(main.percentUsed)}</Text>
  const tone = tempo ? tempoTone(tempo) : 'success'
  const pace = tempo && !tempo.off
    ? <Text size="caption" color={tone === 'success' ? undefined : tone} dimColor={tone === 'success'}>{`${tempoLabel(tempo)} · expected ${pct(tempo.tempo)}`}</Text>
    : null
  return card(el, l, `quota:${q.provider}`, [
    name,
    <Box key="windows" flexDirection={shape.isSpread ? 'row' : 'column'} columnGap={4} rowGap={l.isGraphic ? 1.5 : 0}>
      <Box key={`win:${main.label}`} flexDirection={isAbove ? 'column' : 'row'} alignItems="center" columnGap={2} rowGap={1} {...(shape.isSpread ? SHARE : {})}>
        {ring}
        <Box flexDirection="column" alignItems={isAbove ? 'center' : 'flex-start'} rowGap={l.isGraphic ? 0.4 : 0} minWidth={0}>
          <Text weight="medium">{windowName(main)}</Text>
          {whenLine(el, main, now)}
          {isWeekly(main) ? pace : null}
        </Box>
      </Box>
      {rest.map(w => (
        <Box key={`win:${w.label}`} flexDirection="column" rowGap={l.isGraphic ? 0.7 : 0} {...(shape.isSpread ? { ...SHARE, alignSelf: 'center' } : {})}>
          <Box justifyContent="space-between" columnGap={1}>
            <Text dimColor>{windowName(w)}</Text>
            <Text weight="semibold" tabular>{pct(w.percentUsed)}</Text>
          </Box>
          {level(el, l, w.percentUsed, colorOf(w))}
          <Box justifyContent={isAbove ? 'center' : 'space-between'} alignItems="center" columnGap={1} rowGap={0.4} flexWrap="wrap">
            {whenLine(el, w, now)}
            {isWeekly(w) ? pace : null}
          </Box>
        </Box>
      ))}
    </Box>,
    q.missing ? <Text key="missing" size="caption" dimColor>{q.missing}</Text> : null,
    // Read in the background every quarter of an hour: say when.
    q.provider === CLI_PROVIDER ? <Text key="as-of" size="caption" dimColor>{q.asOf ? `read: ${relTime(q.asOf, now)}` : 'read time unknown'}</Text> : null,
  ], shape.isStacked ? {} : SHARE)
}

/** A card per provider that has numbers, sharing the row equally, four as two rows of two. One without numbers takes no room, but the CLI account says why. */
export function quotaCards(el: El, l: Layout, quotas: readonly QuotaRow[], tempo: Tempo | null, now: number, tempoOff: boolean) {
  const { Box, Text } = el
  const live = quotas.filter(q => q.windows.length > 0 || (q.provider === CLI_PROVIDER && q.missing))
  if (live.length === 0) return card(el, l, 'quota-empty', <Text dimColor>{quotas.find(q => q.missing)?.missing ?? 'reading quota…'}</Text>)
  const perRow = live.length === 4 ? 2 : live.length
  const shape = quotaShape(perRow, l)
  const lines = live.length === perRow ? [live] : [live.slice(0, perRow), live.slice(perRow)]
  return (
    <Box key="quotas" flexDirection="column" gap={CARD_GAP}>
      {lines.map((line, i) => (
        <Box key={`quotas:${i}`} flexDirection={shape.isStacked ? 'column' : 'row'} gap={CARD_GAP}>
          {line.map(q => quotaCard(el, l, q, now, shape, q.provider === 'Claude' ? tempo : null, tempoOff))}
        </Box>
      ))}
    </Box>
  )
}

// --- spend

function sessionRow(el: El, l: Layout, s: UsageSession, now: number) {
  const { Box, Text } = el
  const where = [s.project, s.model && !isNarrow(l) ? shortModel(s.model) : '', relTime(s.lastAt, now)].filter(Boolean).join(' · ')
  return (
    <Box key={`session:${s.id}`} justifyContent="space-between" columnGap={2}>
      <Box flexDirection="column" minWidth={0} flexShrink={1}>
        <Text wrap="end">{s.title || s.id.slice(0, 8)}</Text>
        <Text size="caption" dimColor wrap="end">{where}</Text>
      </Box>
      <Box flexShrink={0}><Text weight="medium" tabular>{fmtTokens(s.total)}</Text></Box>
    </Box>
  )
}

/** Today's total, who spent it (press for the sessions) and the daily trend. `emptyText` stands in until the first read. */
export function spendCard(el: El, l: Layout, providers: readonly UsageProvider[] | null, dayTotal: number, days: readonly DaySpend[], emptyText: string, now: number, openIds: readonly string[], onToggle: (provider: string) => () => void) {
  const { Box, Text, Button } = el
  const used = (providers ?? []).filter(p => p.sessions.length > 0)
  const values = days.map(d => d.total)
  const hasTrend = values.length > 1 && values.some(v => v > 0)
  const avg = hasTrend ? fmtTokens(Math.round(values.reduce((a, b) => a + b, 0) / values.length)) : ''
  const Svg = l.isGraphic && 'Svg' in el ? el.Svg : null
  return card(el, l, 'spend', [
    <Box key="top" flexDirection={isNarrow(l) ? 'column' : 'row'} justifyContent="space-between" columnGap={3} rowGap={1}>
      <Box flexDirection="column" rowGap={l.isGraphic ? 0.6 : 0} minWidth={0}>
        {heading(el, "Today's spend")}
        {used.length ? (
          <Box alignItems="center" columnGap={1}><Text size="title" weight="semibold" tabular>{fmtTokens(dayTotal)}</Text><Text dimColor>tokens</Text></Box>
        ) : <Text dimColor>{providers ? 'nothing used today' : emptyText}</Text>}
        <Box columnGap={2} rowGap={0.4} flexWrap="wrap">
          {used.map(p => (
            <Button key={`use:${p.provider}`} plain onPress={onToggle(p.provider)}>
              <Box alignItems="center" columnGap={0.8}>{picture(el, l, brandSource(p.provider), 14)}<Text size="footnote">{`${p.provider} ${fmtTokens(providerTotal(p).total)}`}</Text></Box>
            </Button>
          ))}
        </Box>
      </Box>
      {hasTrend ? (
        <Box key="trend" flexDirection="column" rowGap={0.4} flexShrink={1} minWidth={0} justifyContent="flex-end">
          {Svg
            ? <Svg source={sparkSource(values)} alt={`spend, last ${values.length} days: ${values.map(fmtTokens).join(', ')}`} width={SPARK_PX.width} height={SPARK_PX.height} />
            : <Text color="success">{sparkBlocks(values)}</Text>}
          <Text size="caption" dimColor>{`${values.length} days · average ${avg}`}</Text>
        </Box>
      ) : null}
    </Box>,
    ...used.filter(p => openIds.includes(p.provider)).flatMap(p => p.sessions.map(s => sessionRow(el, l, s, now))),
  ])
}

// --- projects

export type ProjectActions = {
  readonly toggle: (id: string) => () => void
  readonly remove: (r: ProjectRow) => () => void
  readonly add: (() => void) | null
}

/** Unreadable projects first, then the most changed: what needs a look is on top. */
const byAttention = (a: ProjectRow, b: ProjectRow) => Number(!!b.error) - Number(!!a.error) || b.dirty - a.dirty
const AGE_CELLS = 9
const STATE_CELLS = 11
const BADGE_PX = 28

function projectRow(el: El, l: Layout, r: ProjectRow, now: number, isOpen: boolean, act: ProjectActions) {
  const { Box, Text, Button } = el
  const tone: Tone = r.error ? 'error' : r.dirty > 0 ? 'warning' : 'success'
  const age = relTime(r.lastCommitAt, now)
  const sync = `${r.ahead ? ` ↑${r.ahead}` : ''}${r.behind ? ` ↓${r.behind}` : ''}`
  return (
    <Box key={`row:${r.id}`} flexDirection="column" rowGap={l.isGraphic ? 0.6 : 0}>
      <Button key={toggleKey(l, `proj:${r.id}`, isOpen)} plain onPress={act.toggle(r.id)}>
        <Box alignItems="center" columnGap={1.5} width="100%">
          {picture(el, l, badgeSource(r.error ? 'alert' : r.dirty > 0 ? 'branch' : 'check', TONE_COLOR[tone]), BADGE_PX)}
          <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
            <Text weight="medium" wrap="end">{r.name}</Text>
            <Text size="caption" dimColor={!r.error} color={r.error ? 'error' : undefined} wrap="end">{r.error ?? `${r.branch}${sync}`}</Text>
          </Box>
          {r.error ? null : <Box width={STATE_CELLS} flexShrink={0} justifyContent="flex-end">{pill(el, l, r.dirty > 0 ? `${r.dirty} changed` : 'clean', tone)}</Box>}
          {r.error || isNarrow(l) ? null : <Box width={AGE_CELLS} flexShrink={0} justifyContent="flex-end"><Text size="caption" dimColor wrap="clip">{age}</Text></Box>}
          {icon(el, l, isOpen ? 'down' : 'right', MUTED, 14)}
        </Box>
      </Button>
      {isOpen ? (
        <Box key={`detail:${r.id}`} flexDirection="column" rowGap={0.4} paddingLeft={l.isGraphic ? 5 : 2}>
          {r.error ? null : <Text size="footnote" dimColor>{`Last commit ${age}: ${r.lastCommitSubject || '—'}`}</Text>}
          <Text size="footnote" dimColor>{r.note ? `${r.note.kind === 'handoff' ? 'Handoff' : 'Where it stands'}, ${relTime(r.note.at, now)}: ${r.note.text}` : 'No note'}</Text>
          <Button key={`proj-rm:${r.id}`} plain dimColor label="Remove from list" onPress={act.remove(r)} />
        </Box>
      ) : null}
    </Box>
  )
}

/** `emptyText` stands in for the rows while there are none. */
export function projectsCard(el: El, l: Layout, projects: readonly ProjectRow[], emptyText: string, now: number, openIds: readonly string[], act: ProjectActions) {
  const { Box, Text, Button } = el
  const dirty = projects.filter(r => r.dirty > 0).length
  const broken = projects.filter(r => r.error).length
  return card(el, l, 'projects', [
    <Box key="top" justifyContent="space-between" alignItems="center" columnGap={1}>
      <Box alignItems="center" columnGap={1} minWidth={0}>
        {heading(el, 'Projects')}
        {dirty ? pill(el, l, `${dirty} changed`, 'warning') : null}
        {broken ? pill(el, l, `${broken} unreadable`, 'error') : null}
      </Box>
      {act.add ? <Button key="proj-add" plain dimColor label="+ Add project" onPress={act.add} /> : null}
    </Box>,
    ...(projects.length
      ? [...projects].sort(byAttention).map(r => projectRow(el, l, r, now, openIds.includes(r.id), act))
      : [<Text dimColor>{emptyText}</Text>]),
  ], l.isGraphic ? { rowGap: 1.4 } : {})
}

// --- tools: kit, skills, audit, commands

type AuditView = { readonly week: AuditReport; readonly month: AuditReport }
export type SystemData = {
  readonly kit: KitStatus | null
  readonly skills: readonly SkillRow[] | null
  readonly audit: AuditView | null
  /** Report files, known only while the card is open. */
  readonly paths: readonly string[]
  /** The K1/K2 line (habits sessionMetricsLine). */
  readonly metrics: string | null
}

const PULL_HINT = 'Add to the kit: install.ps1 -Pull -Include <name>'

type Tool = { readonly id: string; readonly icon: IconName; readonly label: string; readonly tone?: Tone; readonly hotkey: string }

function kitTool(kit: KitStatus | null): Tool {
  const base = { id: 'kit', hotkey: 'u' }
  const warnings = kitLines(kit).length
  if (isKitBehind(kit)) return { ...base, icon: 'alert', label: 'New version', tone: 'warning' }
  if (warnings) return { ...base, icon: 'alert', label: `Kit: ${warnings} warning${warnings === 1 ? '' : 's'}`, tone: 'warning' }
  return kit ? { ...base, icon: 'check', label: 'Kit up to date', tone: 'success' } : { ...base, icon: 'alert', label: 'Kit' }
}

const toolsOf = (d: SystemData): readonly Tool[] => [
  kitTool(d.kit),
  ...(d.skills?.length ? [{ id: 'skills', icon: 'layers', label: `${d.skills.length} skill${d.skills.length === 1 ? '' : 's'}`, hotkey: 's' } as const] : []),
  ...(d.audit ? [{ id: 'audit', icon: 'chart', label: 'Audit', hotkey: 'a' } as const] : []),
  { id: 'help', icon: 'terminal', label: 'Commands', hotkey: 'k' },
]

/**
 * The app hands focus back to a pressed button by its key at every redraw, and a scroll redraws the pane.
 * A key that changes with the state lets go of that focus, so the wheel is not held at the button.
 */
export const toggleKey = (l: Layout, key: string, isOpen: boolean) => (l.isGraphic && isOpen ? `${key}:open` : key)

/** One button per tool (`sec:<id>`), all the same width; an open one keeps a bright edge. */
export function toolRow(el: El, l: Layout, d: SystemData, isOpen: (id: string) => boolean, onToggle: (id: string) => () => void) {
  const { Box, Text, Button } = el
  const tools = toolsOf(d)
  if (!l.isGraphic) {
    return <Box key="tools" columnGap={2} flexWrap="wrap">{tools.map(t => <Button key={`sec:${t.id}`} hotkey={t.hotkey} plain label={t.label} onPress={onToggle(t.id)} />)}</Box>
  }
  const perRow = isNarrow(l) ? 2 : tools.length
  const rows = Array.from({ length: Math.ceil(tools.length / perRow) }, (_, i) => tools.slice(i * perRow, (i + 1) * perRow))
  return (
    <Box key="tools" flexDirection="column" rowGap={1}>
      {rows.map((row, i) => (
        <Box key={`tools:${i}`} columnGap={1}>
          {row.map(t => (
            <Box key={`tool:${t.id}`} flexDirection="column" {...SHARE}>
              <Button key={toggleKey(l, `sec:${t.id}`, isOpen(t.id))} plain label={t.label} onPress={onToggle(t.id)}>
                <Box borderStyle="round" borderColor={isOpen(t.id) ? 'success' : undefined} backgroundColor={TOOL_FILL} padding={0.8} paddingX={0.5} alignItems="center" justifyContent="center" columnGap={1}>
                  {icon(el, l, t.icon, t.tone ? TONE_COLOR[t.tone] : MUTED)}
                  <Text size="footnote" weight="medium" wrap="end">{t.label}</Text>
                </Box>
              </Button>
            </Box>
          ))}
        </Box>
      ))}
    </Box>
  )
}

const HELP_ICON: Record<HelpGroup, IconName> = { Armada: 'terminal', Mods: 'layers', Skills: 'chart', Session: 'refresh' }
const COMMAND_CELLS = 21

/** Command guide: a press on a typeable row hands its text to `onPick` (prompt fill). */
export function helpCard(el: El, l: Layout, items: readonly HelpItem[], onPick: (text: string) => void) {
  const { Box, Text, Button } = el
  const row = (i: HelpItem) => {
    const { fill } = i
    const body = (
      <Box flexDirection={isNarrow(l) ? 'column' : 'row'} columnGap={1.5} width="100%">
        <Box width={isNarrow(l) ? undefined : COMMAND_CELLS} flexShrink={0}><Text mono size="footnote" weight="medium">{i.command}</Text></Box>
        <Box flexGrow={1} flexShrink={1} minWidth={0}><Text size="footnote" dimColor>{i.when}</Text></Box>
      </Box>
    )
    return fill === undefined ? <Box key={`cmd:${i.command}`}>{body}</Box> : <Button key={`cmd:${i.command}`} plain onPress={() => onPick(fill)}>{body}</Button>
  }
  return card(el, l, 'help', [
    <Box key="top" flexDirection="column">{heading(el, 'Commands')}<Text size="caption" dimColor>{`Daily flow: ${HELP_FLOW} · press a row to put it in the prompt`}</Text></Box>,
    ...HELP_GROUPS.map(group => ({ group, rows: items.filter(i => i.group === group) })).filter(g => g.rows.length > 0).map(g => (
      <Box key={`grp:${g.group}`} flexDirection="column" rowGap={l.isGraphic ? 0.7 : 0} marginTop={l.isGraphic ? 0.8 : 0}>
        <Box alignItems="center" columnGap={1}>{icon(el, l, HELP_ICON[g.group])}<Text weight="semibold">{g.group}</Text></Box>
        {g.rows.map(row)}
      </Box>
    )),
  ])
}

export type SystemActions = { readonly sync: () => void; readonly update: () => void; readonly pick: (text: string) => void }

/** The open tools' cards, in the row's order. */
export function toolCards(el: El, l: Layout, d: SystemData, help: readonly HelpItem[], isOpen: (id: string) => boolean, act: SystemActions) {
  const { Box, Text, Button } = el
  const line = (text: string) => <Text size="footnote" dimColor>{text}</Text>
  const warnings = kitLines(d.kit)
  const syncable = kitSyncable(d.kit)
  const skills = d.skills ?? []
  const nameOf = (r: SkillRow) => (r.where === 'project' ? `${r.name} (project)` : r.name)
  const own = skills.filter(r => !r.isKit).map(nameOf)
  const ofKit = skills.filter(r => r.isKit).map(nameOf)
  return [
    isOpen('kit') ? card(el, l, 'kit', [
      heading(el, 'Kit'),
      ...(warnings.length ? warnings.map(w => <Text size="footnote" color="warning">{w}</Text>) : [line(d.kit ? 'This machine matches the kit.' : 'Could not read the kit.')]),
      <Box key="actions" columnGap={1} rowGap={0.5} flexWrap="wrap">
        <Button key="kit-update" label="Update kit" onPress={act.update} />
        {syncable > 0 ? <Button key="kit:sync" label={`Sync: ${syncable} file${syncable === 1 ? '' : 's'}`} onPress={act.sync} /> : null}
      </Box>,
    ]) : null,
    isOpen('skills') && skills.length ? card(el, l, 'skills', [
      heading(el, 'Skills'),
      ...[own.length ? `Only in this environment: ${own.join(', ')}` : '', own.length ? PULL_HINT : '', ofKit.length ? `From the kit: ${ofKit.join(', ')}` : ''].filter(Boolean).map(line),
    ]) : null,
    isOpen('audit') && d.audit ? card(el, l, 'audit', [
      heading(el, 'Audit'),
      ...[summaryLine(d.audit.week), summaryLine(d.audit.month), d.metrics ?? '', ...d.paths].filter(Boolean).map(t => line(t.replace(/^AUDIT /, ''))),
    ]) : null,
    isOpen('help') ? helpCard(el, l, help, act.pick) : null,
  ]
}

// --- suggestion

export type SuggestionActions = { readonly apply: () => void; readonly skip: () => void }

/** The hub's one suggestion. */
export function suggestionCard(el: El, l: Layout, s: Suggestion | null, act: SuggestionActions) {
  if (!s) return null
  const { Box, Text, Button } = el
  return card(el, l, 'suggestion', [
    <Box key="text" alignItems="center" columnGap={1}><Box flexShrink={0}>{picture(el, l, badgeSource('alert', TONE_COLOR.warning), 24)}</Box><Box minWidth={0} flexShrink={1}><Text>{s.text}</Text></Box></Box>,
    <Box key="actions" columnGap={1}>
      <Button key="brief-apply" label={`Apply: ${s.applyLabel}`} onPress={act.apply} />
      <Button key="brief-skip" plain dimColor label="Skip" onPress={act.skip} />
    </Box>,
  ], { borderColor: 'warning' })
}
