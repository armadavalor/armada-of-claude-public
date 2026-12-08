// Pure parsing and drawing helpers for the donanim pane; no engine ($) access.
import type { Gpu, HwSample, HwState } from '../types'

export const HISTORY_LEN = 60
const KB_PER_GB = 1024 * 1024
const BYTES_PER_GB = 1024 ** 3
const WARN_PCT = 70
const HOT_PCT = 90
const SPARK = '▁▂▃▄▅▆▇█'

export const EMPTY: HwState = { sample: null, gpu: null, history: { cpu: [], ram: [], gpu: [] }, error: null }

export type Tone = 'success' | 'warning' | 'error'
export const toneOf = (pct: number): Tone => (pct >= HOT_PCT ? 'error' : pct >= WARN_PCT ? 'warning' : 'success')

const clampPct = (n: number) => Math.min(100, Math.max(0, Number.isFinite(n) ? n : 0))
const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * Splits streamed text into whole lines. Returns the lines and the unfinished tail
 * to prepend to the next piece.
 */
export function takeLines(buffer: string, piece: string): { lines: string[]; rest: string } {
  const parts = (buffer + piece).split(/\r?\n/)
  const rest = parts.pop() ?? ''
  return { lines: parts.map(l => l.trim()).filter(Boolean), rest }
}

type RawDisk = { n?: unknown; f?: unknown; s?: unknown }
type RawSample = { host?: unknown; cpu?: unknown; ramFree?: unknown; ramTotal?: unknown; disks?: unknown }

/** One JSON line of the PowerShell sampler → a sample, or null when it is not one. */
export function parseSample(line: string, at: number): HwSample | null {
  let raw: RawSample
  try {
    raw = JSON.parse(line) as RawSample
  } catch {
    return null
  }
  const total = Number(raw.ramTotal)
  const free = Number(raw.ramFree)
  if (!(total > 0) || !Number.isFinite(free)) return null
  const disksRaw: RawDisk[] = Array.isArray(raw.disks) ? raw.disks : raw.disks ? [raw.disks as RawDisk] : []
  const disks = disksRaw
    .map(d => ({ name: String(d.n ?? '?'), size: Number(d.s), free: Number(d.f) }))
    .filter(d => d.size > 0 && Number.isFinite(d.free))
    .map(d => ({ name: d.name, usedPct: round1(clampPct(((d.size - d.free) / d.size) * 100)), freeGb: Math.round(d.free / BYTES_PER_GB) }))
  return {
    host: String(raw.host ?? ''),
    at,
    cpuPct: clampPct(Number(raw.cpu)),
    ramUsedGb: round1((total - free) / KB_PER_GB),
    ramTotalGb: round1(total / KB_PER_GB),
    disks,
  }
}

/** One `nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu` CSV line. */
export function parseGpu(line: string): Gpu | null {
  const cols = line.split(',').map(c => c.trim())
  if (cols.length < 5) return null
  const [name, util, used, total, temp] = cols
  const nums = [util, used, total, temp].map(Number)
  if (nums.some(n => !Number.isFinite(n)) || !(nums[2] > 0)) return null
  return { name, utilPct: clampPct(nums[0]), vramUsedMb: nums[1], vramTotalMb: nums[2], tempC: nums[3] }
}

export const ramPct = (s: HwSample) => clampPct((s.ramUsedGb / s.ramTotalGb) * 100)
export const vramPct = (g: Gpu) => clampPct((g.vramUsedMb / g.vramTotalMb) * 100)

const push = (list: number[], v: number) => [...list, v].slice(-HISTORY_LEN)

export function withSample(st: HwState, s: HwSample): HwState {
  return { ...st, sample: s, error: null, history: { ...st.history, cpu: push(st.history.cpu, s.cpuPct), ram: push(st.history.ram, ramPct(s)) } }
}

export function withGpu(st: HwState, g: Gpu): HwState {
  return { ...st, gpu: g, history: { ...st.history, gpu: push(st.history.gpu, g.utilPct) } }
}

/** Terminal sparkline: one block character per point. */
export function sparkText(values: readonly number[], width: number): string {
  return values.slice(-width).map(v => SPARK[Math.min(SPARK.length - 1, Math.floor((clampPct(v) / 100) * SPARK.length))]).join('')
}

const TONE_HEX: Record<Tone, string> = { success: '#3fb950', warning: '#d29922', error: '#f85149' }
const SVG_NS = 'xmlns="http://www.w3.org/2000/svg"'

/** Graphical sparkline: filled area over the last points, colored by the latest value. */
export function sparkSvg(values: readonly number[], widthPx: number, heightPx: number): string {
  const pts = values.slice(-HISTORY_LEN)
  const track = `<rect width="${widthPx}" height="${heightPx}" rx="3" fill="#808080" fill-opacity="0.12"/>`
  if (pts.length < 2) return `<svg ${SVG_NS} width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}">${track}</svg>`
  const step = widthPx / (HISTORY_LEN - 1)
  const x0 = widthPx - step * (pts.length - 1)
  const xy = pts.map((v, i) => `${round1(x0 + i * step)},${round1(heightPx - (clampPct(v) / 100) * heightPx)}`)
  const color = TONE_HEX[toneOf(pts[pts.length - 1])]
  const area = `<polygon points="${round1(x0)},${heightPx} ${xy.join(' ')} ${widthPx},${heightPx}" fill="${color}" fill-opacity="0.25"/>`
  const line = `<polyline points="${xy.join(' ')}" fill="none" stroke="${color}" stroke-width="1.5"/>`
  return `<svg ${SVG_NS} width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}">${track}${area}${line}</svg>`
}

/** Rounded percent gauge, same look as the armada quota bars. */
export function gaugeSvg(pct: number, widthPx: number, heightPx: number): string {
  const fill = pct > 0 ? Math.min(widthPx, Math.max(heightPx, Math.round((widthPx * clampPct(pct)) / 100))) : 0
  const r = heightPx / 2
  const track = `<rect width="${widthPx}" height="${heightPx}" rx="${r}" fill="#808080" fill-opacity="0.25"/>`
  const value = fill > 0 ? `<rect width="${fill}" height="${heightPx}" rx="${r}" fill="${TONE_HEX[toneOf(pct)]}"/>` : ''
  return `<svg ${SVG_NS} width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}">${track}${value}</svg>`
}

export function barText(pct: number, width: number): string {
  const full = Math.round((clampPct(pct) / 100) * width)
  return '█'.repeat(full) + '░'.repeat(Math.max(0, width - full))
}
