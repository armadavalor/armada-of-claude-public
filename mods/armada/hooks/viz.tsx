// Shared look of the hub pane: tones, gauge, burn-rate, version chip, section rows and calm empty states. Color marks a state, never decoration.
// Pure: no engine ($) access. cards.tsx and register.tsx build on it; it never imports them.
import type { Elements, RenderSurface } from 'claude-code'

import type { QuotaRow, QuotaWindow } from '../types'
import { type Tempo, tempoLabel, tempoPct } from './habits'
import { percentColor, untilTime } from './lib'

export type El = Elements[RenderSurface]
export type Tone = 'success' | 'warning' | 'error'

/** Svg cannot read the theme, so the gauge tones are fixed hex colors. */
export const TONE_HEX: Record<Tone, string> = { success: '#3fb950', warning: '#d29922', error: '#f85149' }

const HOUR_MS = 3_600_000
const WEEK_MS = 7 * 24 * HOUR_MS
const WEEKLY_LABEL = 'weekly'
/** Pace needs some history: below this elapsed share of a window the ETA is noise. */
const MIN_ELAPSED_MS = 10 * 60_000
const MARKER_MIN_PX = 1
const MARKER_CHAR = '┃'
const FILL_CHAR = '━'
const REST_CHAR = '─'
/** Label column of the pane: the overview rows and the section titles share it, so every value starts on one line. */
export const LABEL_COLUMN = 13

/** Window length from its label: '5-hour', '3-hour', 'weekly'; null for anything else. */
export function windowMs(label: string): number | null {
  if (label === WEEKLY_LABEL) return WEEK_MS
  const hours = /^(\d+)-hour$/.exec(label)
  return hours ? Number(hours[1]) * HOUR_MS : null
}

export const isWeekly = (w: QuotaWindow): boolean => w.label === WEEKLY_LABEL && w.resetsAt !== null

/** Gauge tone for a weekly window: green on pace, amber over it, red past the BRAKE margin. */
export function tempoTone(t: Tempo): Tone {
  const label = tempoLabel(t)
  return label === 'BRAKE' ? 'error' : label === 'caution' ? 'warning' : 'success'
}

/** Tone of a window: pace-based on weekly windows that know their reset (unless the tempo switch is off), usage-based otherwise. */
export function windowTone(w: QuotaWindow, now: number, tempoOff = false): Tone {
  return !tempoOff && isWeekly(w) && w.resetsAt !== null
    ? tempoTone({ used: Math.round(w.percentUsed), tempo: tempoPct(w.resetsAt, now) })
    : percentColor(w.percentUsed)
}

/** X of the tempo marker in a bar `widthPx` wide: always inside the bar, never on its very edge. */
export function markerPx(tempo: number, widthPx: number): number {
  const x = Math.round((Math.min(100, Math.max(0, tempo)) / 100) * widthPx)
  return Math.min(widthPx - MARKER_MIN_PX, Math.max(MARKER_MIN_PX, x))
}

export type BarPart = { readonly text: string; readonly kind: 'fill' | 'rest' | 'marker' }

/** Terminal gauge as runs of one style: filled line, rest, and one marker cell at the tempo. */
export function barParts(pct: number, width: number, tempo: number | null): readonly BarPart[] {
  const share = (n: number) => Math.min(100, Math.max(0, n)) / 100
  const filled = Math.round(share(pct) * width)
  const line = (from: number, to: number): BarPart[] => [
    { text: FILL_CHAR.repeat(Math.max(0, Math.min(to, filled) - from)), kind: 'fill' },
    { text: REST_CHAR.repeat(Math.max(0, to - Math.max(from, filled))), kind: 'rest' },
  ]
  const at = tempo === null ? width : Math.min(width - 1, Math.round(share(tempo) * width))
  const parts: BarPart[] = tempo === null ? line(0, width) : [...line(0, at), { text: MARKER_CHAR, kind: 'marker' }, ...line(at + 1, width)]
  return parts.filter(p => p.text !== '')
}

/**
 * Milliseconds until a window fills at the pace so far, or null when it will not fill before it
 * resets (or there is too little history). 0 when already full.
 */
export function burnEta(w: QuotaWindow, now: number): number | null {
  const length = windowMs(w.label)
  if (length === null || w.resetsAt === null) return null
  if (w.percentUsed >= 100) return 0
  const elapsed = length - Math.max(0, w.resetsAt - now)
  if (w.percentUsed <= 0 || elapsed < MIN_ELAPSED_MS) return null
  const eta = ((100 - w.percentUsed) / w.percentUsed) * elapsed
  return now + eta < w.resetsAt ? Math.round(eta) : null
}

/** Warning such as "full in ~2h 10m" for a window on course to fill before its reset; '' otherwise. */
export function burnLabel(w: QuotaWindow, now: number): string {
  const eta = burnEta(w, now)
  if (eta === null) return ''
  return eta === 0 ? 'full' : `full in ~${untilTime(now + eta, now).replace(/^in /, '')}`
}

/** Claude's weekly tempo as the pane shows it; null while the weekly window or its reset is unknown. */
export function claudeTempo(quotas: readonly QuotaRow[], now: number, off = false): Tempo | null {
  const week = quotas.find(q => q.provider === 'Claude')?.windows.find(isWeekly)
  return week && week.resetsAt !== null ? { used: Math.round(week.percentUsed), tempo: tempoPct(week.resetsAt, now), off } : null
}

/** Closed "Other quota" summary: each provider but Claude by its fullest window, `Codex 31%`. */
export function otherQuotas(quotas: readonly QuotaRow[], now: number): readonly { readonly text: string; readonly tone: Tone }[] {
  return quotas.filter(q => q.provider !== 'Claude' && q.windows.length > 0).map(q => {
    const worst = q.windows.reduce((a, b) => (b.percentUsed > a.percentUsed ? b : a))
    return { text: `${q.provider} ${Math.round(worst.percentUsed)}%`, tone: windowTone(worst, now) }
  })
}

/** 5h usage (percent) from which the toast fires. */
export const FIVE_HOUR_ALERT_PCT = 80

export type Alerts = { readonly brake: boolean; readonly five: boolean }

/** Which thresholds the Claude quota is past right now: tempo BRAKE (7d; never while the tempo switch is off) and 5h at the alert level. */
export function alertState(quotas: readonly QuotaRow[], now: number, tempoOff = false): Alerts {
  const claude = quotas.find(q => q.provider === 'Claude')
  const five = claude?.windows.find(w => w.label === '5-hour')
  const week = claude?.windows.find(isWeekly)
  return {
    brake: !tempoOff && !!week && week.resetsAt !== null && tempoLabel({ used: Math.round(week.percentUsed), tempo: tempoPct(week.resetsAt, now) }) === 'BRAKE',
    five: !!five && five.percentUsed >= FIVE_HOUR_ALERT_PCT,
  }
}

/** Toast texts for thresholds crossed since `prev`; staying past one, or dropping below it, says nothing. */
export function alertToasts(prev: Alerts, cur: Alerts): readonly string[] {
  return [
    cur.brake && !prev.brake ? 'Tempo BRAKE · your weekly use is running ahead of the tempo' : '',
    cur.five && !prev.five ? `5-hour quota is above ${FIVE_HOUR_ALERT_PCT}%` : '',
  ].filter(Boolean)
}

/** Short model name: claude-opus-5-5 -> opus-5-5, gpt-6-sol stays. */
export const shortModel = (model: string): string => model.replace(/^claude-/, '')

const SPARK_CELLS = '▁▂▃▄▅▆▇█'

/** One block per value, scaled to the largest; zero is the lowest block, any use at least the next one. */
export function sparkBlocks(values: readonly number[]): string {
  const max = Math.max(0, ...values)
  const top = SPARK_CELLS.length - 1
  return values.map(v => SPARK_CELLS[v <= 0 || max <= 0 ? 0 : 1 + Math.round((v / max) * (top - 1))]).join('')
}

/** A filled label: the surface's own background fill with inverse text. */
export function chip(el: El, text: string, tone: Tone) {
  const { Text } = el
  return (
    <Text backgroundColor={tone} color="inverseText" bold>{` ${text} `}</Text>
  )
}

/** One row of the pane's grid: dim label in the shared column, then the value. */
export function field(el: El, key: string, label: string, value: readonly unknown[]) {
  const { Box, Text } = el
  return (
    <Box key={key} gap={1}>
      <Box width={LABEL_COLUMN} flexShrink={0} paddingLeft={2}>
        <Text dimColor>{label}</Text>
      </Box>
      {value as never}
    </Box>
  )
}

/**
 * Collapsible hub section: a grid row whose title (▸/▾) toggles the indented body under it.
 * `sec:<id>` is the toggle's key, `title:<id>` the row's. `summary` is dim text, or ready nodes.
 */
export function section(el: El, id: string, title: string, summary: string | readonly unknown[], isOpen: boolean, onToggle: () => void, body: readonly unknown[]) {
  const { Box, Text, Button } = el
  return (
    <Box key={`card:${id}`} flexDirection="column">
      <Box key={`title:${id}`} gap={1}>
        <Box width={LABEL_COLUMN} flexShrink={0}>
          <Button key={`sec:${id}`} plain onPress={onToggle}>
            {isOpen ? '▾ ' : '▸ '}
            <Text bold={isOpen}>{title}</Text>
          </Button>
        </Box>
        {typeof summary !== 'string' ? (summary as never) : summary ? <Text dimColor wrap="truncate-end">{summary}</Text> : null}
      </Box>
      {isOpen ? <Box key={`body:${id}`} flexDirection="column" paddingLeft={2} marginBottom={1}>{body as never}</Box> : null}
    </Box>
  )
}

/** Calm empty/stale state: a quiet line with a hint of what happens next, never an alarm. */
export function calm(el: El, key: string, text: string, hint?: string) {
  const { Box, Text } = el
  return (
    <Box key={key}>
      <Text dimColor wrap="truncate-end">{hint ? `${text} · ${hint}` : text}</Text>
    </Box>
  )
}
