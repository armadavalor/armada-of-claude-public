// Pane drawing helpers. Pure: no engine ($) access, so they can live outside register.tsx.
import type { DaySpend, Note, ProjectRow, QuotaRow, QuotaWindow, UsageProvider, UsageSession } from '../types'
import { type Tempo, tempoLabel, tempoPct } from './habits'
import { HELP_FLOW, HELP_GROUPS, type HelpItem } from './help'
import { fmtTokens, kitLines, kitSyncable, plural, providerTotal, relTime, skillSummary, untilTime } from './lib'
import type { KitStatus, SkillRow } from './lib'
import { type El, LABEL_COLUMN, TONE_HEX, type Tone, barParts, burnLabel, calm, field, isWeekly, markerPx, otherQuotas, section, shortModel, sparkBlocks, tempoTone, windowTone } from './viz'

/** What the pane's width allows: the gauge cells, and whether side details fit. */
export type Layout = { readonly gauge: number; readonly isNarrow: boolean; readonly isGraphic: boolean }

const GAUGE_MIN = 10
const GAUGE_MAX = 32
/** Cells a quota row needs beside its gauge: label column, percent, reset and fill time. */
const GAUGE_RESERVED = LABEL_COLUMN + 48
const NARROW_COLUMNS = 72
const PERCENT_COLUMN = 4
const NAME_COLUMN_MAX = 22
const STATE_COLUMN = 11
const PROVIDER_COLUMN = 11
const TOTAL_COLUMN = 6

export const layoutOf = (columns: number, isGraphic: boolean): Layout => ({
  gauge: Math.max(GAUGE_MIN, Math.min(GAUGE_MAX, columns - GAUGE_RESERVED)),
  isNarrow: columns < NARROW_COLUMNS,
  isGraphic,
})

/** Quota data older than this is labelled with its age. */
const STALE_MS = 60_000

const GAUGE_HEIGHT = 12
const TRACK_HEIGHT = 6
const MARKER_WIDTH = 2
const MARKER_FILL = '#e6edf3'
const MARKER_EDGE = '#0d1117'
const GAUGE_CELL_PX = 8
const DOT_SIZE = 8
const NEUTRAL = '#808080'
const SVG_NS = 'xmlns="http://www.w3.org/2000/svg"'

/**
 * The `Svg` constructor on a graphical surface; null on the terminal, whose table
 * lists `Svg` but draws nothing for it.
 */
const svgOf = (el: El, isGraphic: boolean) => (isGraphic && 'Svg' in el ? el.Svg : null)

/** Color for a text only when it calls for attention; a good state stays plain. */
const alertColor = (tone: Tone) => (tone === 'success' ? undefined : tone)

/**
 * Slim rounded track with a tone-colored fill; a non-zero value always shows at least a dot.
 * `tempoPx` draws the even-pace marker taller than the track, light with a dark edge, so it reads on fill, track and either theme.
 */
export function gaugeSource(pct: number, widthPx: number, tone: Tone, tempoPx: number | null = null): string {
  const ratio = Math.min(100, Math.max(0, pct)) / 100
  const fill = ratio > 0 ? Math.min(widthPx, Math.max(TRACK_HEIGHT, Math.round(widthPx * ratio))) : 0
  const r = TRACK_HEIGHT / 2
  const y = (GAUGE_HEIGHT - TRACK_HEIGHT) / 2
  const track = `<rect y="${y}" width="${widthPx}" height="${TRACK_HEIGHT}" rx="${r}" fill="${NEUTRAL}" fill-opacity="0.25"/>`
  const value = fill > 0 ? `<rect y="${y}" width="${fill}" height="${TRACK_HEIGHT}" rx="${r}" fill="${TONE_HEX[tone]}"/>` : ''
  const marker =
    tempoPx === null
      ? ''
      : `<rect x="${tempoPx - MARKER_WIDTH / 2}" width="${MARKER_WIDTH}" height="${GAUGE_HEIGHT}" rx="1" fill="${MARKER_FILL}" stroke="${MARKER_EDGE}" stroke-opacity="0.6" stroke-width="0.5"/>`
  return `<svg ${SVG_NS} width="${widthPx}" height="${GAUGE_HEIGHT}" viewBox="0 0 ${widthPx} ${GAUGE_HEIGHT}">${track}${value}${marker}</svg>`
}

const SPARK_HEIGHT = 16
const SPARK_BAR_PX = 5
const SPARK_GAP_PX = 2
const SPARK_MIN_BAR_PX = 2
const sparkWidth = (count: number) => count * (SPARK_BAR_PX + SPARK_GAP_PX) - SPARK_GAP_PX

/** Bars scaled to the busiest day, today (the last) at full strength; a quiet day keeps a hairline. */
export function sparkSource(values: readonly number[]): string {
  const max = Math.max(0, ...values)
  const width = sparkWidth(values.length)
  const bars = values.map((v, i) => {
    const h = v <= 0 || max <= 0 ? SPARK_MIN_BAR_PX : Math.max(SPARK_MIN_BAR_PX, Math.round((v / max) * SPARK_HEIGHT))
    const opacity = v <= 0 ? 0.25 : i === values.length - 1 ? 1 : 0.5
    return `<rect x="${i * (SPARK_BAR_PX + SPARK_GAP_PX)}" y="${SPARK_HEIGHT - h}" width="${SPARK_BAR_PX}" height="${h}" rx="1" fill="${NEUTRAL}" fill-opacity="${opacity}"/>`
  })
  return `<svg ${SVG_NS} width="${width}" height="${SPARK_HEIGHT}" viewBox="0 0 ${width} ${SPARK_HEIGHT}">${bars.join('')}</svg>`
}

/** Daily token trend, oldest first: the bars (Svg or blocks) and, where it fits, the daily average. Nothing when there is nothing to draw. */
export function trendRow(el: El, days: readonly DaySpend[], { isGraphic, isNarrow }: Layout) {
  const { Box, Text } = el
  const values = days.map(d => d.total)
  if (values.length < 2 || values.every(v => v <= 0)) return null
  const avg = `${values.length}-day avg ${fmtTokens(Math.round(values.reduce((a, b) => a + b, 0) / values.length))}`
  const Svg = svgOf(el, isGraphic)
  return (
    <Box key="trend" gap={1}>
      {Svg
        ? <Svg source={sparkSource(values)} alt={`spend, last ${values.length} days: ${values.map(fmtTokens).join(', ')}`} width={sparkWidth(values.length)} height={SPARK_HEIGHT} />
        : <Text dimColor>{sparkBlocks(values)}</Text>}
      {isNarrow ? null : <Text dimColor wrap="truncate-end">{avg}</Text>}
    </Box>
  )
}

export function dotSource(tone: Tone): string {
  const r = DOT_SIZE / 2
  const fill = tone === 'success' ? `fill="${NEUTRAL}" fill-opacity="0.5"` : `fill="${TONE_HEX[tone]}"`
  return `<svg ${SVG_NS} width="${DOT_SIZE}" height="${DOT_SIZE}" viewBox="0 0 ${DOT_SIZE} ${DOT_SIZE}"><circle cx="${r}" cy="${r}" r="${r}" ${fill}/></svg>`
}

const windowOf = (q: QuotaRow | undefined, isIt: (w: QuotaWindow) => boolean) => q?.windows.find(isIt)
const isFiveHour = (w: QuotaWindow) => w.label === '5-hour'
const isWeek = (w: QuotaWindow) => w.label === 'weekly'

/** Always-visible top of the pane: Claude's 5-hour and weekly gauges and the tempo state. */
export function overview(el: El, quotas: readonly QuotaRow[], tempo: Tempo | null, now: number, layout: Layout, tempoOff: boolean, onRefresh: () => void) {
  const { Box, Text, Button } = el
  const claude = quotas.find(q => q.provider === 'Claude')
  if (!claude || claude.windows.length === 0) {
    return field(el, 'overview', 'Claude', [calm(el, claude ? 'missing:Claude' : 'quotas-loading', claude?.missing ?? 'reading quota…')])
  }
  const row = (label: string, w: QuotaWindow | undefined) => w
    ? quotaLine(el, 'Claude', label, w, now, layout, tempoOff)
    : field(el, `quota-row:${label}`, label, [<Text dimColor>—</Text>])
  const isStale = claude.asOf !== null && now - claude.asOf > STALE_MS
  const tone = tempo ? tempoTone(tempo) : 'success'
  return (
    <Box key="overview" flexDirection="column">
      {row('5-hour', windowOf(claude, isFiveHour))}
      {row('Weekly', windowOf(claude, isWeek))}
      {field(el, 'tempo', 'Tempo', tempo
        ? [
            <Text bold color={alertColor(tone)}>{tempoLabel(tempo)}</Text>,
            tempo.off ? null : <Text dimColor wrap="truncate-end">{`expected now ${tempo.tempo}%`}</Text>,
          ]
        : [<Text dimColor>—</Text>])}
      {isStale ? field(el, 'claude-age', '', [
        <Text dimColor wrap="truncate-end">{`Claude quota read ${relTime(claude.asOf ?? 0, now)}`}</Text>,
        <Button key="quota:Claude" plain label="↻" onPress={onRefresh} />,
      ]) : null}
    </Box>
  )
}

/** One window: gauge, percent, then what matters next (when it fills at this pace, when it resets). */
function quotaLine(el: El, provider: string, label: string, w: QuotaWindow, now: number, { gauge, isGraphic }: Layout, tempoOff = false) {
  const { Box, Text } = el
  const tone = windowTone(w, now, tempoOff)
  const burn = burnLabel(w, now)
  const until = untilTime(w.resetsAt, now).replace(/^in (.+)$/, '$1 left')
  const tempo = isWeekly(w) && w.resetsAt !== null && !tempoOff ? tempoPct(w.resetsAt, now) : null
  const pct = Math.round(w.percentUsed)
  const Svg = svgOf(el, isGraphic)
  const widthPx = gauge * GAUGE_CELL_PX
  return field(el, `quota-row:${provider}:${w.label}`, label, [
    Svg ? (
      <Svg
        source={gaugeSource(w.percentUsed, widthPx, tone, tempo === null ? null : markerPx(tempo, widthPx))}
        alt={`${provider} ${w.label}: ${pct}% used${tempo === null ? '' : ` · tempo ${tempo}%`}`}
        width={widthPx}
        height={GAUGE_HEIGHT}
      />
    ) : (
      <Box flexShrink={0}>
        <Text>
          {barParts(w.percentUsed, gauge, tempo).map(p => (
            <Text color={p.kind === 'fill' ? tone : undefined} dimColor={p.kind === 'rest'} bold={p.kind === 'marker'}>{p.text}</Text>
          ))}
        </Text>
      </Box>
    ),
    <Box width={PERCENT_COLUMN} flexShrink={0}>
      <Text bold tabular color={alertColor(tone)}>{`${pct}%`}</Text>
    </Box>,
    <Text wrap="truncate-end">
      <Text color="warning">{burn}</Text>
      <Text dimColor>{burn && until ? ` · ${until}` : until}</Text>
    </Text>,
  ])
}

/** Windows the overview does not already show. */
const extraWindows = (q: QuotaRow) => (q.provider === 'Claude' ? q.windows.filter(w => !isFiveHour(w) && !isWeek(w)) : q.windows)

/** "Other quota" section: Codex, Antigravity and any further Claude window. `onRefresh` re-reads one live provider alone. */
export function otherQuotaBlock(el: El, quotas: readonly QuotaRow[], now: number, layout: Layout, isOpen: boolean, onToggle: () => void, onRefresh: (provider: string) => (() => void) | undefined) {
  const { Box, Text, Button } = el
  const others = quotas.filter(q => q.provider !== 'Claude' || extraWindows(q).length > 0)
  if (others.length === 0) return null
  const summary = otherQuotas(quotas, now).map((p, i) => <Text key={p.text} dimColor={p.tone === 'success'} color={alertColor(p.tone)}>{`${i ? '· ' : ''}${p.text}`}</Text>)
  return section(el, 'quotas', 'Other quota', isOpen ? '' : summary, isOpen, onToggle, others.map(q => {
    const refresh = q.provider === 'Claude' ? undefined : onRefresh(q.provider)
    return (
      <Box key={q.provider} flexDirection="column">
        <Box gap={1}>
          <Text bold>{q.provider}</Text>
          {q.asOf !== null && now - q.asOf > STALE_MS ? <Text dimColor>{relTime(q.asOf, now)}</Text> : null}
          {refresh ? <Button key={`quota:${q.provider}`} plain label="↻" onPress={refresh} /> : null}
          {q.missing ? <Text dimColor wrap="truncate-end">{q.missing}</Text> : null}
        </Box>
        {q.missing ? null : extraWindows(q).map(w => quotaLine(el, q.provider, w.label, w, now, layout))}
      </Box>
    )
  }))
}

/** Closed "Projects" row: how many projects, how many need a look. */
export function projectSummary(el: El, rows: readonly ProjectRow[]) {
  const { Text } = el
  const dirty = rows.filter(r => r.dirty > 0).length
  const broken = rows.filter(r => r.error).length
  return [
    <Text wrap="truncate-end">
      <Text dimColor>{`${plural(rows.length, 'project')} · `}</Text>
      {dirty ? <Text color="warning">{`${dirty} changed`}</Text> : <Text dimColor>{broken ? 'no changes' : 'all clean'}</Text>}
      {broken ? <Text color="error">{` · ${broken} unreadable`}</Text> : null}
    </Text>,
  ]
}

/** Shared name column, so branch and state line up under each other. */
export const nameColumn = (rows: readonly ProjectRow[]): number => Math.min(NAME_COLUMN_MAX, Math.max(0, ...rows.map(r => r.name.length)))

/**
 * One project: a single summary row (press ▸ to open); open adds the last commit and the handoff/left-off note.
 * `key` of the toggle is `proj:<id>`, of "remove" `proj-rm:<id>`. A narrow pane keeps branch and age for the detail.
 */
export function projectCard(el: El, r: ProjectRow, now: number, { isGraphic, isNarrow }: Layout, nameWidth: number, isOpen: boolean, onToggle: () => void, onRemove: () => void) {
  const { Box, Text, Button } = el
  const tone: Tone = r.error ? 'error' : r.dirty > 0 ? 'warning' : 'success'
  const Svg = svgOf(el, isGraphic)
  const age = relTime(r.lastCommitAt, now)
  const isSynced = !r.ahead && !r.behind
  return (
    <Box key={r.id} flexDirection="column">
      <Box justifyContent="space-between" gap={1}>
        <Box gap={1}>
          <Button key={`proj:${r.id}`} plain label={isOpen ? '▾' : '▸'} onPress={onToggle} />
          {Svg ? <Svg source={dotSource(tone)} alt={`status: ${tone}`} width={DOT_SIZE} height={DOT_SIZE} /> : <Text color={alertColor(tone)} dimColor={tone === 'success'}>●</Text>}
          <Box width={nameWidth} flexShrink={0}><Text wrap="truncate-end">{r.name}</Text></Box>
          {r.error
            ? <Text color="error" wrap="truncate-end">{r.error}</Text>
            : <Box width={STATE_COLUMN} flexShrink={0}><Text color={alertColor(tone)} dimColor={tone === 'success'}>{r.dirty > 0 ? `${r.dirty} changed` : 'clean'}</Text></Box>}
          {r.error || isNarrow ? null : <Text dimColor wrap="truncate-end">{r.branch}</Text>}
          {r.error || isSynced ? null : <Text>{`↑${r.ahead} ↓${r.behind}`}</Text>}
        </Box>
        <Box gap={2} flexShrink={0}>
          {r.error || isNarrow ? null : <Text dimColor>{age}</Text>}
          <Button key={`proj-rm:${r.id}`} plain dimColor label="remove" onPress={onRemove} />
        </Box>
      </Box>
      {isOpen ? (
        <Box key={`detail:${r.id}`} flexDirection="column" paddingLeft={4}>
          {r.error ? null : <Text dimColor wrap="truncate-end">{`${isNarrow ? `${r.branch} · ` : ''}last commit${isNarrow ? ` ${age}` : ''}: ${r.lastCommitSubject || '—'}`}</Text>}
          {r.note ? noteLine(el, r.note, now) : <Text dimColor>no note</Text>}
        </Box>
      ) : null}
    </Box>
  )
}

function noteLine(el: El, note: Note, now: number) {
  const { Text } = el
  return (
    <Text>
      <Text dimColor>{`${note.kind === 'handoff' ? 'handoff' : 'left off'}, ${relTime(note.at, now)}: `}</Text>
      {note.text}
    </Text>
  )
}

/** Command guide, drawn only while open (header button or `k`): a press on a typeable row hands its text to `onPick` (prompt fill). */
export function helpBlock(el: El, items: readonly HelpItem[], onPick: (text: string) => void, onToggle: () => void) {
  const { Box, Text, Button } = el
  const row = (i: HelpItem) =>
    i.fill !== undefined ? (
      <Button key={`cmd:${i.command}`} plain onPress={() => onPick(i.fill ?? '')}>
        {i.command} <Text dimColor>{i.when}</Text>
      </Button>
    ) : (
      <Text key={`cmd:${i.command}`} wrap="truncate-end">
        {i.command}
        <Text dimColor>{` ${i.when}`}</Text>
      </Text>
    )
  return section(el, 'help', 'Commands', HELP_FLOW, true, onToggle, [
    <Text key="help-head" dimColor wrap="truncate-end">Press a row to put its command in the prompt.</Text>,
    ...HELP_GROUPS.map(group => ({ group, rows: items.filter(i => i.group === group) })).filter(g => g.rows.length > 0).map(g => (
      <Box key={`grp:${g.group}`} flexDirection="column" marginTop={1}>
        <Text bold>{g.group}</Text>
        {g.rows.map(row)}
      </Box>
    )),
  ])
}

/** Kit section, only when there are warnings: the first one is the closed row itself; Sync when one-sided changes can be copied. */
export function kitBlock(el: El, kit: KitStatus | null, isOpen: boolean, onToggle: () => void, onSync: () => void) {
  const lines = kitLines(kit)
  if (lines.length === 0) return null
  const { Box, Text, Button } = el
  const syncable = kitSyncable(kit)
  const summary = [
    <Text color="warning" wrap="truncate-end">{lines[0]}</Text>,
    lines.length > 1 ? <Box flexShrink={0}><Text dimColor>{`+${lines.length - 1}`}</Text></Box> : null,
  ]
  return section(el, 'kit', 'Kit', isOpen ? plural(lines.length, 'warning') : summary, isOpen, onToggle, [
    ...lines.map(line => <Text key={`kit:${line}`} color="warning">{line}</Text>),
    syncable > 0 ? (
      <Box key="kit-sync">
        <Button key="kit:sync" label={`Sync (${plural(syncable, 'file')})`} onPress={onSync} />
      </Box>
    ) : null,
  ])
}

const PULL_HINT = 'To add one to the kit: install.ps1 -Pull -Include <name>'

/** Installed skills: this-env-only ones a row each, the kit's own as one quiet paragraph. Null before the first read. */
export function skillsBlock(el: El, rows: readonly SkillRow[] | null, isOpen: boolean, onToggle: () => void) {
  if (!rows || rows.length === 0) return null
  const { Box, Text } = el
  const label = (r: SkillRow) => (r.where === 'project' ? `${r.name} (project)` : r.name)
  const local = rows.filter(r => !r.isKit)
  const kit = rows.filter(r => r.isKit)
  return section(el, 'skills', 'Skills', skillSummary(rows), isOpen, onToggle, [
    ...local.map(r => (
      <Box key={`skill:${r.where}:${r.name}`} gap={1}>
        <Text>{label(r)}</Text>
        <Text dimColor>this env only</Text>
      </Box>
    )),
    local.length ? <Text key="skills-hint" dimColor>{PULL_HINT}</Text> : null,
    kit.length ? <Text key="skills-kit" dimColor>{`From the kit: ${kit.map(label).join(', ')}`}</Text> : null,
  ])
}

/**
 * One provider's spend today: a summary row (press ▸ for per-session lines) with its
 * share of the day's total. `key` of the toggle is `use:<provider>`.
 */
export function usageBlock(el: El, p: UsageProvider, dayTotal: number, now: number, isNarrow: boolean, isOpen: boolean, onToggle: () => void) {
  const { Box, Text, Button } = el
  const sum = providerTotal(p)
  const share = dayTotal > 0 ? Math.round((sum.total / dayTotal) * 100) : 0
  const hasSessions = p.sessions.length > 0
  return (
    <Box key={p.provider} flexDirection="column">
      <Box justifyContent="space-between" gap={1}>
        <Box gap={1}>
          {hasSessions ? <Button key={`use:${p.provider}`} plain label={isOpen ? '▾' : '▸'} onPress={onToggle} /> : <Text> </Text>}
          <Box width={PROVIDER_COLUMN} flexShrink={0}><Text>{p.provider}</Text></Box>
          {hasSessions ? <Box width={TOTAL_COLUMN} flexShrink={0}><Text bold tabular>{fmtTokens(sum.total)}</Text></Box> : null}
          <Text dimColor wrap="truncate-end">
            {hasSessions ? `${plural(p.sessions.length, 'session')} · ${share}%` : p.missing ?? 'no use today'}
          </Text>
        </Box>
        {hasSessions && !isNarrow ? <Text dimColor wrap="truncate-end">{`output ${fmtTokens(sum.output)} · cache ${fmtTokens(sum.cacheRead)}`}</Text> : null}
      </Box>
      {isOpen ? p.sessions.map(s => usageLine(el, s, now, isNarrow)) : null}
    </Box>
  )
}



function usageLine(el: El, s: UsageSession, now: number, isNarrow: boolean) {
  const { Box, Text } = el
  return (
    <Box key={s.id} justifyContent="space-between" gap={2} paddingLeft={2}>
      <Box gap={1}>
        <Box width={TOTAL_COLUMN} flexShrink={0}><Text tabular>{fmtTokens(s.total)}</Text></Box>
        <Text wrap="truncate-end">
          {s.title || s.id.slice(0, 8)}
          <Text dimColor>{` · ${s.project}${s.model && !isNarrow ? ` · ${shortModel(s.model)}` : ''}`}</Text>
        </Text>
      </Box>
      {isNarrow ? null : <Box flexShrink={0}><Text dimColor>{`input ${fmtTokens(s.input + s.cacheWrite)} · output ${fmtTokens(s.output)} · ${relTime(s.lastAt, now)}`}</Text></Box>}
    </Box>
  )
}
