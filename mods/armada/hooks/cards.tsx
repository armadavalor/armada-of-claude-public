// Pane drawing helpers. Pure: no engine ($) access, so they can live outside register.tsx.
import type { DaySpend, Note, ProjectRow, QuotaRow, QuotaWindow, UsageProvider, UsageSession } from '../types'
import { HELP_FLOW, HELP_GROUPS, type HelpItem } from './help'
import { bar, fmtTokens, kitLines, kitSyncable, providerTotal, relTime, skillSummary, untilTime } from './lib'
import type { KitStatus, SkillRow } from './lib'
import { type El, TONE_HEX, barWithMarker, burnLabel, calm, card, chip, isWeekly, markerPx, section, shortModel, sparkBlocks, tempoPct, windowTone } from './viz'

export const BAR_MIN = 8
export const BAR_MAX = 24
export const BAR_RESERVED = 34
const LABEL_WIDTH = 9
/** Quota data older than this is labelled with its age. */
const STALE_MS = 60_000

const GAUGE_HEIGHT = 10
const MARKER_WIDTH = 2
const MARKER_FILL = '#e6edf3'
const MARKER_EDGE = '#0d1117'
const GAUGE_CELL_PX = 8
const DOT_SIZE = 10
const SVG_NS = 'xmlns="http://www.w3.org/2000/svg"'

/**
 * The `Svg` constructor on a graphical surface; null on the terminal, whose table
 * lists `Svg` but draws nothing for it.
 */
const svgOf = (el: El, isGraphic: boolean) => (isGraphic && 'Svg' in el ? el.Svg : null)

/**
 * Rounded track with a tone-colored fill; a non-zero value always shows at least a dot.
 * `tempoPx` draws the even-pace marker: a thin light line with a dark edge so it reads on fill and track alike.
 */
export function gaugeSource(pct: number, widthPx: number, tone: keyof typeof TONE_HEX, tempoPx: number | null = null): string {
  const ratio = Math.min(100, Math.max(0, pct)) / 100
  const fill = ratio > 0 ? Math.min(widthPx, Math.max(GAUGE_HEIGHT, Math.round(widthPx * ratio))) : 0
  const r = GAUGE_HEIGHT / 2
  const track = `<rect width="${widthPx}" height="${GAUGE_HEIGHT}" rx="${r}" fill="#808080" fill-opacity="0.25"/>`
  const value = fill > 0 ? `<rect width="${fill}" height="${GAUGE_HEIGHT}" rx="${r}" fill="${TONE_HEX[tone]}"/>` : ''
  const marker =
    tempoPx === null
      ? ''
      : `<rect x="${tempoPx - MARKER_WIDTH / 2}" width="${MARKER_WIDTH}" height="${GAUGE_HEIGHT}" fill="${MARKER_FILL}" stroke="${MARKER_EDGE}" stroke-opacity="0.6" stroke-width="0.5"/>`
  return `<svg ${SVG_NS} width="${widthPx}" height="${GAUGE_HEIGHT}" viewBox="0 0 ${widthPx} ${GAUGE_HEIGHT}">${track}${value}${marker}</svg>`
}

const SPARK_HEIGHT = 16
const SPARK_BAR_PX = 8
const SPARK_GAP_PX = 3
const SPARK_MIN_BAR_PX = 2
const SPARK_PAST = '#808080'
const SPARK_TODAY = '#d97757'

/** Bars scaled to the busiest day: past days grey, the last (today) in the Claude orange; a quiet day keeps a hairline. */
export function sparkSource(values: readonly number[]): string {
  const max = Math.max(0, ...values)
  const width = values.length * (SPARK_BAR_PX + SPARK_GAP_PX) - SPARK_GAP_PX
  const bars = values.map((v, i) => {
    const h = v <= 0 || max <= 0 ? SPARK_MIN_BAR_PX : Math.max(SPARK_MIN_BAR_PX, Math.round((v / max) * SPARK_HEIGHT))
    const fill = i === values.length - 1 ? SPARK_TODAY : SPARK_PAST
    const opacity = v <= 0 ? 0.25 : i === values.length - 1 ? 1 : 0.6
    return `<rect x="${i * (SPARK_BAR_PX + SPARK_GAP_PX)}" y="${SPARK_HEIGHT - h}" width="${SPARK_BAR_PX}" height="${h}" rx="1.5" fill="${fill}" fill-opacity="${opacity}"/>`
  })
  return `<svg ${SVG_NS} width="${width}" height="${SPARK_HEIGHT}" viewBox="0 0 ${width} ${SPARK_HEIGHT}">${bars.join('')}</svg>`
}

/** Daily token trend: dim "son N gün", the bars (Svg or blocks), the daily average. A calm line when there is nothing to draw. */
export function trendRow(el: El, days: readonly DaySpend[] | null, isGraphic: boolean) {
  const { Box, Text } = el
  const values = (days ?? []).map(d => d.total)
  if (values.length < 2 || values.every(v => v <= 0)) return calm(el, 'trend', 'günlük eğilim için henüz yeterli veri yok')
  const label = `son ${values.length} gün`
  const avg = `ort ${fmtTokens(Math.round(values.reduce((a, b) => a + b, 0) / values.length))}/gün`
  const Svg = svgOf(el, isGraphic)
  return (
    <Box key="trend" gap={1}>
      <Text dimColor>{label}</Text>
      {Svg
        ? <Svg source={sparkSource(values)} alt={`${label} harcama: ${values.map(fmtTokens).join(', ')}`} width={values.length * (SPARK_BAR_PX + SPARK_GAP_PX) - SPARK_GAP_PX} height={SPARK_HEIGHT} />
        : <Text color="claude">{sparkBlocks(values)}</Text>}
      <Text dimColor>{avg}</Text>
    </Box>
  )
}

export function dotSource(tone: keyof typeof TONE_HEX): string {
  const r = DOT_SIZE / 2
  return `<svg ${SVG_NS} width="${DOT_SIZE}" height="${DOT_SIZE}" viewBox="0 0 ${DOT_SIZE} ${DOT_SIZE}"><circle cx="${r}" cy="${r}" r="${r}" fill="${TONE_HEX[tone]}"/></svg>`
}

/** `onRefresh` adds a ↻ that re-reads this provider alone; rows without a live source get none. */
export function quotaBlock(el: El, q: QuotaRow, now: number, width: number, isGraphic = false, onRefresh?: () => void) {
  const { Box, Text, Button } = el
  const isStale = q.asOf !== null && (q.provider === 'Codex' || now - q.asOf > STALE_MS)
  const stale = isStale && q.asOf ? ` · veri ${relTime(q.asOf, now)}` : ''
  return (
    <Box key={q.provider} flexDirection="column" marginTop={1}>
      <Box gap={1}>
        <Text>
          <Text bold>{q.provider}</Text>
          <Text color="warning">{stale}</Text>
        </Text>
        {onRefresh ? <Button key={`quota:${q.provider}`} plain label="↻" onPress={onRefresh} /> : null}
      </Box>
      {q.missing ? (
        calm(el, `missing:${q.provider}`, q.missing, onRefresh ? '↻ ile yeniden oku' : undefined)
      ) : (
        q.windows.map(w => quotaLine(el, q.provider, w, now, width, isGraphic))
      )}
    </Box>
  )
}

function quotaLine(el: El, provider: string, w: QuotaWindow, now: number, width: number, isGraphic: boolean) {
  const { Box, Text } = el
  const color = windowTone(w, now)
  const until = untilTime(w.resetsAt, now)
  const burn = burnLabel(w, now)
  const tempo = isWeekly(w) && w.resetsAt !== null ? tempoPct(w.resetsAt, now) : null
  const tail = [until ? (until === 'sıfırlandı' ? until : `sıfırlanma: ${until}`) : '', burn].filter(Boolean).join('  ')
  const Svg = svgOf(el, isGraphic)
  if (Svg) {
    const widthPx = width * GAUGE_CELL_PX
    const alt = `${provider} ${w.label}: %${Math.round(w.percentUsed)} kullanıldı${tempo === null ? '' : ` · tempo %${tempo}`}`
    return (
      <Box key={w.label} gap={1}>
        <Text dimColor>{`  ${w.label.padEnd(LABEL_WIDTH)}`}</Text>
        <Svg
          source={gaugeSource(w.percentUsed, widthPx, color, tempo === null ? null : markerPx(tempo, widthPx))}
          alt={alt}
          width={widthPx}
          height={GAUGE_HEIGHT}
        />
        <Text bold color={color}>{`%${Math.round(w.percentUsed)}`}</Text>
        <Text dimColor wrap="truncate-end">{tail}</Text>
      </Box>
    )
  }
  return (
    <Text key={w.label} wrap="truncate-end">
      <Text dimColor>{`  ${w.label.padEnd(LABEL_WIDTH)}`}</Text>
      <Text color={color}>{tempo === null ? bar(w.percentUsed, width) : barWithMarker(w.percentUsed, width, tempo)}</Text>
      <Text bold color={color}>{` %${Math.round(w.percentUsed)}`.padEnd(6)}</Text>
      <Text dimColor>{tail}</Text>
    </Text>
  )
}

/**
 * One project: a single summary row (press ▸ to open); open adds the bordered detail
 * (last commit, devir/nerede note). `key` of the toggle is `proj:<id>`, of "çıkar" `proj-rm:<id>`.
 */
export function projectCard(el: El, r: ProjectRow, now: number, isGraphic: boolean, isOpen: boolean, onToggle: () => void, onRemove?: () => void) {
  const { Box, Text, Button } = el
  const isDirty = r.dirty > 0
  const border = r.error ? 'error' : isDirty ? 'warning' : undefined
  const tone = r.error ? 'error' : isDirty ? 'warning' : 'success'
  const Svg = svgOf(el, isGraphic)
  const header = (
    <Box justifyContent="space-between">
      <Box gap={1}>
        <Button key={`proj:${r.id}`} plain label={isOpen ? '▾' : '▸'} onPress={onToggle} />
        {Svg ? <Svg source={dotSource(tone)} alt={`durum: ${tone}`} width={DOT_SIZE} height={DOT_SIZE} /> : <Text color={tone}>●</Text>}
        <Text bold wrap="truncate-end">{r.name}</Text>
        {r.error ? null : <Text color="claude" wrap="truncate-end">{`⎇ ${r.branch}`}</Text>}
        {r.error ? <Text color="error" wrap="truncate-end">{r.error}</Text> : summaryChips(el, r)}
      </Box>
      <Box gap={1}>
        <Text dimColor>{r.error ? '' : relTime(r.lastCommitAt, now)}</Text>
        {onRemove ? <Button key={`proj-rm:${r.id}`} plain label="çıkar" onPress={onRemove} /> : null}
      </Box>
    </Box>
  )
  if (!isOpen) return <Box key={r.id} flexDirection="column">{header}</Box>
  return (
    <Box key={r.id} flexDirection="column" borderStyle="round" borderColor={border} borderDimColor={!border} paddingX={1}>
      {header}
      {r.error ? null : <Text dimColor wrap="truncate-end">{`son commit: ${r.lastCommitSubject || '—'}`}</Text>}
      {r.note ? noteLine(el, r.note, now) : <Text dimColor italic>not yok</Text>}
    </Box>
  )
}

/** Sync + dirty state as chips; quiet text when clean and in sync. */
function summaryChips(el: El, r: ProjectRow) {
  const { Text } = el
  const isSynced = !r.ahead && !r.behind
  return [
    isSynced ? null : chip(el, `↑${r.ahead} ↓${r.behind}`, 'claude', 'sync'),
    r.dirty > 0 ? chip(el, `${r.dirty} değişik`, 'warning', 'dirty') : <Text key="clean" color="success">temiz</Text>,
  ]
}

function noteLine(el: El, note: Note, now: number) {
  const { Text } = el
  const isDevir = note.kind === 'devir'
  return (
    <Text wrap="truncate-end">
      <Text color={isDevir ? 'claude' : undefined} dimColor={!isDevir} bold={isDevir}>{isDevir ? '↳ devir' : '↳ nerede'}</Text>
      <Text dimColor>{` (${relTime(note.at, now)}) `}</Text>
      <Text italic>{note.text}</Text>
    </Text>
  )
}

/** KOMUTLAR section: a press on a typeable row hands its text to `onPick` (prompt fill). */
export function helpBlock(el: El, items: readonly HelpItem[], onPick: (text: string) => void, isOpen: boolean, onToggle: () => void) {
  const { Box, Text, Button } = el
  const row = (i: HelpItem) =>
    i.fill !== undefined ? (
      <Button key={`cmd:${i.command}`} plain onPress={() => onPick(i.fill ?? '')}>
        <Text wrap="truncate-end">
          {i.command} <Text dimColor>{i.when}</Text>
        </Text>
      </Button>
    ) : (
      <Text key={`cmd:${i.command}`} wrap="truncate-end">
        <Text color="claude">{i.command}</Text>
        <Text dimColor>{` ${i.when}`}</Text>
      </Text>
    )
  return section(el, 'help', 'KOMUTLAR', HELP_FLOW, isOpen, onToggle, [
    ...HELP_GROUPS.map(group => (
      <Box key={`grp:${group}`} flexDirection="column" marginTop={1}>
        <Text bold dimColor>{group}</Text>
        {items.filter(i => i.group === group).map(row)}
      </Box>
    )),
    <Text key="help-foot" dimColor italic wrap="truncate-end">satıra bas → kutuya yazılır</Text>,
  ], 'claude', 'k')
}

/** KİT section, only when there are warnings: one line each, ⇄ Eşitle when one-sided changes can be copied. */
export function kitBlock(el: El, kit: KitStatus | null, isOpen: boolean, onToggle: () => void, onSync: () => void) {
  const lines = kitLines(kit)
  if (lines.length === 0) return null
  const { Box, Text, Button } = el
  const syncable = kitSyncable(kit)
  return section(el, 'kit', 'KİT', `${lines.length} uyarı`, isOpen, onToggle, [
    ...lines.map(line => (
      <Text key={`kit:${line}`} color="warning" wrap="truncate-end">{line}</Text>
    )),
    syncable > 0 ? (
      <Box key="kit-sync">
        <Button key="kit:sync" label={`⇄ Eşitle (${syncable} dosya)`} onPress={onSync} />
      </Box>
    ) : null,
  ], 'warning')
}

const PULL_HINT = 'kite eklemek için: install.ps1 -Pull -Include <ad>'

/** Installed skills: kit ones dim, this-env-only ones in warning with a "yalnız bu env" tag. Null before the first read. */
export function skillsBlock(el: El, rows: readonly SkillRow[] | null, isOpen: boolean, onToggle: () => void) {
  if (!rows || rows.length === 0) return null
  const { Box, Text } = el
  const hasLocal = rows.some(r => !r.isKit)
  return section(el, 'skills', "SKILL'LER", skillSummary(rows), isOpen, onToggle, [
    ...(hasLocal ? [<Text key="skills-hint" dimColor wrap="truncate-end">{PULL_HINT}</Text>] : []),
    ...rows.map(r => (
      <Box key={`skill:${r.where}:${r.name}`} gap={1}>
        <Text dimColor={r.isKit} color={r.isKit ? undefined : 'warning'}>{r.name}</Text>
        {r.where === 'proje' ? <Text dimColor>(proje)</Text> : null}
        {r.isKit ? null : <Text color="warning">yalnız bu env</Text>}
      </Box>
    )),
  ])
}

/**
 * One provider's spend today: a summary row (press ▸ for per-session lines) with its
 * share of the day's total. `key` of the toggle is `use:<provider>`.
 */
export function usageBlock(el: El, p: UsageProvider, dayTotal: number, now: number, isOpen: boolean, onToggle: () => void) {
  const { Box, Text, Button } = el
  const sum = providerTotal(p)
  const share = dayTotal > 0 ? Math.round((sum.total / dayTotal) * 100) : 0
  const hasSessions = p.sessions.length > 0
  const header = (
    <Box justifyContent="space-between">
      <Box gap={1}>
        {hasSessions ? <Button key={`use:${p.provider}`} plain label={isOpen ? '▾' : '▸'} onPress={onToggle} /> : <Text dimColor>·</Text>}
        <Text bold>{p.provider}</Text>
        {hasSessions ? <Text bold color="claude">{fmtTokens(sum.total)}</Text> : null}
        <Text dimColor wrap="truncate-end">
          {hasSessions ? `${p.sessions.length} oturum · %${share}` : p.missing ?? 'bugün kullanım yok'}
        </Text>
      </Box>
      {hasSessions ? <Text dimColor wrap="truncate-end">{`çıkış ${fmtTokens(sum.output)} · önbellek ${fmtTokens(sum.cacheRead)}`}</Text> : null}
    </Box>
  )
  if (!isOpen || !hasSessions) return <Box key={p.provider} flexDirection="column">{header}</Box>
  return (
    <Box key={p.provider} flexDirection="column">
      {header}
      {p.sessions.map(s => usageLine(el, s, now))}
    </Box>
  )
}

function usageLine(el: El, s: UsageSession, now: number) {
  const { Box, Text } = el
  const name = s.title || s.id.slice(0, 8)
  return (
    <Box key={s.id} justifyContent="space-between" paddingLeft={2}>
      <Text wrap="truncate-end">
        <Text bold>{fmtTokens(s.total).padEnd(6)}</Text>
        <Text>{` ${name}`}</Text>
        <Text dimColor>{` · ${s.project}${s.model ? ` · ${shortModel(s.model)}` : ''}`}</Text>
      </Text>
      <Text dimColor wrap="truncate-end">{`giriş ${fmtTokens(s.input + s.cacheWrite)} · çıkış ${fmtTokens(s.output)} · ${relTime(s.lastAt, now)}`}</Text>
    </Box>
  )
}
