// Shared look of the hub pane: tones, tempo marker, burn-rate, badge strip, card and calm empty states.
// Pure: no engine ($) access. cards.tsx and register.tsx build on it; it never imports them.
import type { Elements, RenderSurface } from 'claude-code'

import type { QuotaRow, QuotaWindow } from '../types'
import { type Tempo, tempoLabel } from './habits'
import { percentColor, untilTime } from './lib'

export type El = Elements[RenderSurface]
export type Tone = 'success' | 'warning' | 'error' | 'claude'
type GaugeTone = 'success' | 'warning' | 'error'

/** Svg cannot read the theme, so the gauge tones are fixed hex colors. */
export const TONE_HEX: Record<GaugeTone, string> = { success: '#3fb950', warning: '#d29922', error: '#f85149' }

const HOUR_MS = 3_600_000
const WEEK_MS = 7 * 24 * HOUR_MS
const WEEKLY_LABEL = 'haftalık'
/** Pace needs some history: below this elapsed share of a window the ETA is noise. */
const MIN_ELAPSED_MS = 10 * 60_000
const MARKER_MIN_PX = 1
export const MARKER_CHAR = '│'

/** Window length from its label: '5 saat', '3 saat', 'haftalık'; null for anything else. */
export function windowMs(label: string): number | null {
  if (label === WEEKLY_LABEL) return WEEK_MS
  const hours = /^(\d+) saat$/.exec(label)
  return hours ? Number(hours[1]) * HOUR_MS : null
}

export const isWeekly = (w: QuotaWindow): boolean => w.label === WEEKLY_LABEL && w.resetsAt !== null

/** Where "even pace" sits on a weekly window, 0-100: the share of the week already elapsed. */
export function tempoPct(resetsAt: number, now: number): number {
  const elapsed = WEEK_MS - Math.max(0, resetsAt - now)
  return Math.round(Math.min(100, Math.max(0, (elapsed / WEEK_MS) * 100)))
}

/** Gauge tone for a weekly window: green on pace, amber over it, red past the FREN margin. */
export function tempoTone(t: Tempo): GaugeTone {
  const label = tempoLabel(t)
  return label === 'FREN' ? 'error' : label === 'dikkat' ? 'warning' : 'success'
}

/** Tone of a window: pace-based on weekly windows that know their reset, usage-based otherwise. */
export function windowTone(w: QuotaWindow, now: number): GaugeTone {
  return isWeekly(w) && w.resetsAt !== null
    ? tempoTone({ used: Math.round(w.percentUsed), tempo: tempoPct(w.resetsAt, now) })
    : percentColor(w.percentUsed)
}

/** X of the tempo marker in a bar `widthPx` wide: always inside the bar, never on its very edge. */
export function markerPx(tempo: number, widthPx: number): number {
  const x = Math.round((Math.min(100, Math.max(0, tempo)) / 100) * widthPx)
  return Math.min(widthPx - MARKER_MIN_PX, Math.max(MARKER_MIN_PX, x))
}

/** Text bar for the terminal: `bar()` cells with one cell turned into the tempo marker. */
export function barWithMarker(pct: number, width: number, tempo: number | null): string {
  const filled = Math.round((Math.min(100, Math.max(0, pct)) / 100) * width)
  const cells = Array.from<unknown, string>({ length: width }, (_, i) => (i < filled ? '█' : '░'))
  if (tempo !== null) cells[Math.min(width - 1, Math.round((Math.min(100, Math.max(0, tempo)) / 100) * width))] = MARKER_CHAR
  return cells.join('')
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

/** "doluyor: ~2 sa 10 dk sonra" for a window on course to fill before its reset; '' otherwise. */
export function burnLabel(w: QuotaWindow, now: number): string {
  const eta = burnEta(w, now)
  if (eta === null) return ''
  return eta === 0 ? 'doldu' : `⚡ ~${untilTime(now + eta, now)} dolar`
}

export type Badge = { readonly key: string; readonly label: string; readonly value: string; readonly tone: Tone | null }

const MISSING = '—'
/** tempoLabel() words as shown in the strip (toUpperCase would turn dikkat into DIKKAT). */
const STATE_TEXT: Record<string, string> = { normal: 'NORMAL', dikkat: 'DİKKAT', FREN: 'FREN', kapalı: 'KAPALI' }

/** Top strip: Claude 5h %, 7d %, tempo state (KAPALI when the tempo switch is off), model. Missing data shows a dim dash, never a guess. */
export function badgeItems(quotas: readonly QuotaRow[], now: number, model: string, tempoOff = false): readonly Badge[] {
  const claude = quotas.find(q => q.provider === 'Claude')
  const five = claude?.windows.find(w => w.label === '5 saat')
  const week = claude?.windows.find(isWeekly)
  const pct = (w: QuotaWindow | undefined): string => (w ? `%${Math.round(w.percentUsed)}` : MISSING)
  const tempo: Tempo | null = week && week.resetsAt !== null ? { used: Math.round(week.percentUsed), tempo: tempoPct(week.resetsAt, now), off: tempoOff } : null
  return [
    { key: '5h', label: '5h', value: pct(five), tone: five ? percentColor(five.percentUsed) : null },
    { key: '7d', label: '7d', value: pct(week), tone: week ? windowTone(week, now) : null },
    { key: 'tempo', label: 'tempo', value: tempo ? STATE_TEXT[tempoLabel(tempo)] ?? MISSING : MISSING, tone: tempo ? tempoTone(tempo) : null },
    { key: 'model', label: 'model', value: model ? shortModel(model) : MISSING, tone: model ? 'claude' : null },
  ]
}

export type Part = { readonly text: string; readonly tone: GaugeTone | null }

const SHORT_PROVIDER: Record<string, string> = { Claude: 'C', Codex: 'Cx', Antigravity: 'Ag' }
const dim = (text: string): Part => ({ text, tone: null })

/** One-line quota summary: `C 5h 78% · 7d 52%/48 │ Cx 31% │ Ag 9%`. Rows without windows are skipped; [] when none remain. */
export function compactParts(quotas: readonly QuotaRow[], now: number): readonly Part[] {
  const groups = quotas.filter(q => q.windows.length > 0).map((q): readonly Part[] => {
    const name = dim(`${SHORT_PROVIDER[q.provider] ?? q.provider} `)
    if (q.provider === 'Claude') {
      const five = q.windows.find(w => w.label === '5 saat')
      const week = q.windows.find(isWeekly)
      const parts: Part[] = []
      if (five) parts.push(dim('5h '), { text: `${Math.round(five.percentUsed)}%`, tone: windowTone(five, now) })
      if (week && week.resetsAt !== null) {
        if (parts.length > 0) parts.push(dim(' · '))
        parts.push(dim('7d '), { text: `${Math.round(week.percentUsed)}%/${tempoPct(week.resetsAt, now)}`, tone: windowTone(week, now) })
      }
      if (parts.length > 0) return [name, ...parts]
    }
    const worst = q.windows.reduce((a, b) => (b.percentUsed > a.percentUsed ? b : a))
    return [name, { text: `${Math.round(worst.percentUsed)}%`, tone: windowTone(worst, now) }]
  })
  return groups.flatMap((g, i) => (i === 0 ? g : [dim(' │ '), ...g]))
}

/** 5h usage (percent) from which the toast fires. */
export const FIVE_HOUR_ALERT_PCT = 80

export type Alerts = { readonly fren: boolean; readonly five: boolean }

/** Which thresholds the Claude quota is past right now: tempo FREN (7d; never while the tempo switch is off) and 5h at the alert level. */
export function alertState(quotas: readonly QuotaRow[], now: number, tempoOff = false): Alerts {
  const claude = quotas.find(q => q.provider === 'Claude')
  const five = claude?.windows.find(w => w.label === '5 saat')
  const week = claude?.windows.find(isWeekly)
  return {
    fren: !tempoOff && !!week && week.resetsAt !== null && tempoLabel({ used: Math.round(week.percentUsed), tempo: tempoPct(week.resetsAt, now) }) === 'FREN',
    five: !!five && five.percentUsed >= FIVE_HOUR_ALERT_PCT,
  }
}

/** Toast texts for thresholds crossed since `prev`; staying past one, or dropping below it, says nothing. */
export function alertToasts(prev: Alerts, cur: Alerts): readonly string[] {
  return [
    cur.fren && !prev.fren ? 'Tempo FREN · haftalık kullanım hızın tempoyu aştı' : '',
    cur.five && !prev.five ? `5 saatlik kota %${FIVE_HOUR_ALERT_PCT} üstünde` : '',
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
export function chip(el: El, text: string, tone: Tone, key?: string) {
  const { Text } = el
  return (
    <Text key={key} backgroundColor={tone} color="inverseText" bold>{` ${text} `}</Text>
  )
}

/** k9s-style strip: dim name, filled value. Wraps on a narrow pane instead of clipping. */
export function badgeStrip(el: El, badges: readonly Badge[]) {
  const { Box, Text } = el
  return (
    <Box key="badges" gap={2} flexWrap="wrap">
      {badges.map(b => (
        <Box key={`badge:${b.key}`} gap={1}>
          <Text dimColor>{b.label}</Text>
          {b.tone ? chip(el, b.value, b.tone) : <Text dimColor>{b.value}</Text>}
        </Box>
      ))}
    </Box>
  )
}

/** Section container: one border, one padding, so every block of the pane breathes the same. */
export function card(el: El, key: string, children: readonly unknown[], tone: Tone | null = 'claude') {
  const { Box } = el
  return (
    <Box key={key} flexDirection="column" borderStyle="round" borderColor={tone ?? undefined} borderDimColor={tone === null} paddingX={1}>
      {children as never}
    </Box>
  )
}

/**
 * Collapsible hub section: a card whose head row (▸/▾ + title + dim summary) toggles its body.
 * `sec:<id>` is the toggle's key, `title:<id>` the head row's.
 */
export function section(el: El, id: string, title: string, summary: string, isOpen: boolean, onToggle: () => void, body: readonly unknown[], tone: Tone | null = 'claude', hotkey?: string) {
  const { Box, Text, Button } = el
  return card(el, `card:${id}`, [
    <Box key={`title:${id}`} justifyContent="space-between" gap={1}>
      <Button key={`sec:${id}`} plain hotkey={hotkey} onPress={onToggle}>
        {isOpen ? '▾ ' : '▸ '}
        <Text bold color={tone ?? 'claude'}>{title}</Text>
      </Button>
      {summary ? <Text dimColor wrap="truncate-end">{summary}</Text> : null}
    </Box>,
    ...(isOpen ? body : []),
  ], tone)
}

/** Calm empty/stale state: a quiet line with a hint of what happens next, never an alarm. */
export function calm(el: El, key: string, text: string, hint?: string) {
  const { Box, Text } = el
  return (
    <Box key={key} gap={1}>
      <Text dimColor>○</Text>
      <Text dimColor italic wrap="truncate-end">{hint ? `${text} · ${hint}` : text}</Text>
    </Box>
  )
}
