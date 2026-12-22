// What the hub's numbers mean: tones, burn rate, tempo, threshold alerts. Pure: no engine ($) access.
import type { QuotaRow, QuotaWindow } from '../types'
import { type Tempo, tempoLabel, tempoPct } from './habits'
import { percentColor } from './lib'

export type Tone = 'success' | 'warning' | 'error'

const HOUR_MS = 3_600_000
const WEEK_MS = 7 * 24 * HOUR_MS
const WEEKLY_LABEL = 'weekly'
/** Pace needs some history: below this elapsed share of a window the ETA is noise. */
const MIN_ELAPSED_MS = 10 * 60_000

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

/** Claude's weekly tempo as the pane shows it; null while the weekly window or its reset is unknown. */
export function claudeTempo(quotas: readonly QuotaRow[], now: number, off = false): Tempo | null {
  const week = quotas.find(q => q.provider === 'Claude')?.windows.find(isWeekly)
  return week && week.resetsAt !== null ? { used: Math.round(week.percentUsed), tempo: tempoPct(week.resetsAt, now), off } : null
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
