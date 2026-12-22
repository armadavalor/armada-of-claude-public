// Armada backdrop: deep teal gradient, still northern lights, and the `.aa` dev tag bottom-right. The tag typing itself out to `.armada`
// and back is the only motion: every moving pixel is repainted under the app's blurred glass, and Desktop holds a heavy scene still.
// Root needs a viewBox: without one Desktop sizes the drawing by the markup's default 300x150, so it never fills the window.
// xMaxYMax slice crops from the top/left only, so the bottom-right corner (the tag) stays in view on any window.
const VIEW_W = 1600
const VIEW_H = 1000

export const PALETTE = {
  deep: '#071616',
  dark: '#0e2626',
  mid: '#17413d',
  light: '#22594f',
  gold: '#a6864b',
  cream: '#f2dbae',
} as const

// live: the tag types itself out now and then; still: the same picture held still.
export const VARIANTS = ['live', 'still'] as const
export type Variant = (typeof VARIANTS)[number]

// System font name first, then the family name; the tag only, UI text is the app's own.
// Unquoted, like the official scenes: Desktop's frame takes their CSS as written; quoted names are the one thing ours had that theirs do not.
const TAG_FONT = 'Modern Vision Regular, Modern Vision, Cormorant Garamond, Georgia, serif'
const TAG_SCALE = 2.1

// mulberry32: tiny seeded PRNG so the grain is the same on every build.
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// --- aurora ---------------------------------------------------------------
// Northern-lights curtains across the top band.
// Each is a wavy band filled with a vertical gradient fading at both edges, so no blur filter is needed. Held still: four
// window-wide bands swaying at once were most of the scene's cost. Visible top is y~140 on a wide window (slice crops the top).
const RIBBONS = [
  { id: 'au1', color: '#4fe0a8', alpha: 0.42, base: 330, h: 190, amp: 38, period: 900, phase: 0.0 },
  { id: 'au2', color: '#36c2b4', alpha: 0.36, base: 380, h: 150, amp: 30, period: 700, phase: 2.1 },
  { id: 'au3', color: '#7fe8c0', alpha: 0.3, base: 280, h: 120, amp: 26, period: 560, phase: 4.0 },
  { id: 'au4', color: '#9b8cf0', alpha: 0.22, base: 250, h: 110, amp: 34, period: 1100, phase: 1.2 },
] as const

const RIBBON_FROM = -300
const RIBBON_TO = VIEW_W + 300
const RIBBON_STEP = 40
// Smooth wavy bands read better than curtains of vertical rays.
const ribbonPath = (r: (typeof RIBBONS)[number]) => {
  const xs = Array.from({ length: (RIBBON_TO - RIBBON_FROM) / RIBBON_STEP + 1 }, (_, i) => RIBBON_FROM + i * RIBBON_STEP)
  const y = (x: number) => Math.round(r.base + r.amp * Math.sin((x / r.period) * 2 * Math.PI + r.phase))
  const bottom = xs.map((x, i) => `${i ? 'L' : 'M'}${x} ${y(x)}`).join('')
  const top = [...xs].reverse().map(x => `L${x} ${y(x) - r.h}`).join('')
  return `${bottom}${top}Z`
}

const AURORA_DEFS = RIBBONS.map(r => `
    <linearGradient id="${r.id}-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${r.color}" stop-opacity="0"/><stop offset="0.72" stop-color="${r.color}" stop-opacity="${r.alpha}"/><stop offset="1" stop-color="${r.color}" stop-opacity="0"/></linearGradient>`).join('')
const AURORA_MARKUP = RIBBONS.map(r => `
  <path class="ribbon" d="${ribbonPath(r)}" fill="url(#${r.id}-g)"/>`).join('')
// Film grain without a filter: a fixed tile of faint light and dark specks, one path per shade (a tag per speck made 420 of them).
const GRAIN_TILE = 96
const GRAIN_SPECKS = 420
const GRAIN_SHADES = [['#b9dad4', 0.07], ['#b9dad4', 0.12], [PALETTE.deep, 0.14], [PALETTE.deep, 0.22]] as const
const GRAIN = (() => {
  const rand = rng(37)
  const at = () => Math.floor(rand() * GRAIN_TILE)
  return GRAIN_SHADES.map(([fill, alpha]) => {
    const specks = Array.from({ length: GRAIN_SPECKS / GRAIN_SHADES.length }, () => `M${at()} ${at()}h1v1h-1z`).join('')
    return `<path d="${specks}" fill="${fill}" fill-opacity="${alpha}"/>`
  }).join('')
})()
const GRAIN_DEFS = `
    <pattern id="grain" width="${GRAIN_TILE}" height="${GRAIN_TILE}" patternUnits="userSpaceOnUse">${GRAIN}</pattern>`

// Now and then 'rmad' is typed into the middle of '.aa' (.a|a) and deleted again; the last 'a' never moves, so the caret sits just left of it.
const TYPE_CYCLE_S = 30
const TYPE_START_S = 3
const TYPE_STEPS: readonly (readonly [string, number])[] = [
  ['.ara', 0.18], ['.arma', 0.18], ['.armaa', 0.18], ['.armada', 2.4],
  ['.armaa', 0.12], ['.arma', 0.12], ['.ara', 0.12],
]
const TYPE_WORDS = ['.aa', ...new Set(TYPE_STEPS.map(([w]) => w))]
const TYPE_END_S = TYPE_START_S + TYPE_STEPS.reduce((n, [, d]) => n + d, 0)

// Windows [from, to) in seconds when each word shows; '.aa' fills the rest of the cycle.
const typeWindows = (word: string): (readonly [number, number])[] => {
  if (word === '.aa') return [[0, TYPE_START_S], [TYPE_END_S, TYPE_CYCLE_S]]
  let t = TYPE_START_S
  return TYPE_STEPS.flatMap(([w, d]) => { const from = t; t += d; return w === word ? [[from, t] as const] : [] })
}
const onOff = (name: string, windows: readonly (readonly [number, number])[]) => {
  const pct = (t: number) => `${((t / TYPE_CYCLE_S) * 100).toFixed(4)}%`
  const stops = windows.flatMap(([a, b]) => [`${pct(a)} { opacity: 1; }`, `${pct(b)} { opacity: 0; }`])
  return `@keyframes ${name} { 0% { opacity: 0; } ${stops.join(' ')} }
    .${name.slice(2)} { animation: ${name} ${TYPE_CYCLE_S}s step-end infinite; }`
}
const CARET_BLINK_S = 0.4
const CARET_LEAD_S = 0.8 // the caret blinks in place a moment before the first letter
const caretWindows = (): (readonly [number, number])[] => {
  const out: [number, number][] = []
  for (let t = TYPE_START_S - CARET_LEAD_S; t < TYPE_END_S; t += CARET_BLINK_S * 2) out.push([t, Math.min(t + CARET_BLINK_S, TYPE_END_S)])
  return out
}
const TYPE_CSS = [...TYPE_WORDS.map((w, i) => onOff(`k-tw${i}`, typeWindows(w))), onOff('k-caret', caretWindows())].join('\n    ') + '\n    '

const tagMarkup = (still: boolean) => (still ? ['.aa'] : TYPE_WORDS).map((w, i) => `
      <g class="tw${i}"${i ? ' opacity="0"' : ''}><text class="aa aa-glow" x="-63" y="111" text-anchor="end">${w}</text><text class="aa aa-body" x="-64" y="110" text-anchor="end">${w}</text></g>`).join('') +
  // A '|' set before an invisible 'a' in the same font ends exactly where the last 'a' starts, whatever font the system picks.
  (still ? '' : `<text class="aa caret" x="-64" y="110" text-anchor="end" opacity="0"><tspan fill="${PALETTE.cream}">|</tspan><tspan fill-opacity="0">a</tspan></text>`)

// Without motion (still, or a person who asked for less) the tag rests as '.aa'.
const STYLE = (motion: string) => `
  <style>
    .aa { font-family: ${TAG_FONT}; font-size: 40px; letter-spacing: 1px; }
    .aa-body { fill: ${PALETTE.gold}; }
    .aa-glow { fill: ${PALETTE.cream}; opacity: 0.18; }
    ${motion ? `
    ${motion}
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }` : ''}
  </style>`

// Like the official theme-examples scenes: one fixed SVG whose CSS keyframes run in Desktop's isInteractive frame,
// no filters (an feTurbulence layer repainted under every animated frame cost ~155 ms each, measured 2026-11-15).
// Plain ASCII only, like every official scene: with other letters Desktop's frame held the whole scene still (2026-11-15).
function draw(variant: Variant): string {
  const still = variant === 'still'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" width="100%" height="100%" preserveAspectRatio="xMaxYMax slice">${STYLE(still ? '' : TYPE_CSS)}
  <defs>
    <linearGradient id="sea" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${PALETTE.light}"/>
      <stop offset="0.22" stop-color="${PALETTE.mid}"/>
      <stop offset="0.5" stop-color="${PALETTE.dark}"/>
      <stop offset="1" stop-color="${PALETTE.deep}"/>
    </linearGradient>
    <radialGradient id="vignette" cx="0.25" cy="0.2" r="1.1">
      <stop offset="0.3" stop-color="${PALETTE.deep}" stop-opacity="0"/>
      <stop offset="1" stop-color="${PALETTE.deep}" stop-opacity="0.85"/>
    </radialGradient>${AURORA_DEFS}${GRAIN_DEFS}
  </defs>
  <rect width="100%" height="100%" fill="url(#sea)"/>
  <rect width="100%" height="100%" fill="url(#vignette)"/>${AURORA_MARKUP}
  <rect width="100%" height="100%" fill="url(#grain)"/>
  <g transform="translate(${VIEW_W} ${VIEW_H}) scale(${TAG_SCALE}) translate(0,-150)">${tagMarkup(still)}
  </g>
</svg>`
}

// Built once: a render hands back the same string, so the frame never reloads and the typing never restarts.
const SCENES: Record<Variant, string> = { live: draw('live'), still: draw('still') }
export const sceneSvg = (variant: Variant): string => SCENES[variant]

export function parseVariant(args: string): Variant | 'off' | undefined {
  const word = args.trim().toLowerCase()
  if (word === 'off') return 'off'
  return VARIANTS.find(v => v === word)
}

export const sceneId = (variant: Variant) => `armada-${variant}`

export const parseScene = (scene: string): Variant | undefined => VARIANTS.find(v => sceneId(v) === scene)
