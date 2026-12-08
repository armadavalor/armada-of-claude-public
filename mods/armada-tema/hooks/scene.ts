// Armada backdrop: deep teal gradient, the `.aa` dev tag bottom-right (now and then typed out to `.armada`), and rare little sketches around it.
// Root needs a viewBox: without one Desktop sizes the drawing by the markup's default 300x150, so it never fills the window.
// xMaxYMax slice crops from the top/left only, so the bottom-right corner (the tag and the sketches) stays in view on any window.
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

const MASCOT = '#d77757' // Clawd's own orange, as Claude Code draws it
const CLAWD_EYE = '#141414'

// canli: the northern-lights curtains, tag shimmer and sketches; durgun: the same picture held still.
export const VARIANTS = ['canli', 'durgun'] as const
export type Variant = (typeof VARIANTS)[number]

export const SKETCHES = ['duello', 'dans', 'uyku', 'selam'] as const
export type Sketch = (typeof SKETCHES)[number]
// What a scene starts with: one sketch at once, or all of them a few seconds apart.
export type Play = Sketch | 'hepsi'

// System font name first, then the family name; the tag only, UI text is the app's own.
// Unquoted, like the official scenes: Desktop's frame takes their CSS as written; quoted names are the one thing ours had that theirs do not.
const TAG_FONT = 'Modern Vision Regular, Modern Vision, Cormorant Garamond, Georgia, serif'
const BUBBLE_FONT = 'Segoe UI, system-ui, sans-serif'

// --- sketches -------------------------------------------------------------
// All sketches share one long cycle in a seeded order with random gaps (1-3 min), so they come on
// their own. shortcut: CSS cannot draw true random gaps, so the pattern repeats each cycle; the seed changes per theme set.
const GAP_MIN_S = 60
const GAP_MAX_S = 3 * 60
// The message column covers the window's foot up to ~78% of its width, so the cast stands above the tag in the right gutter.
const CAST_DX = 70
const CAST_DY = -45
const LEAD_S = 3 // the first sketch right after a session opens
const PLAY_DELAY_S = 0.6
const CAST_SCALE = 2.1 // tag and cast, bottom-right

type Frame = readonly [number, string]
type Track = { cls: string; frames: readonly Frame[] }

const T = (x: number, y: number, extra = '') => `transform:translate(${x}px,${y}px)${extra ? ' ' + extra : ''}`
const show = (x: number, y: number, extra = '') => `opacity:1;${T(x, y, extra)}`
const hide = (x: number, y: number, extra = '') => `opacity:0;${T(x, y, extra)}`

function keyframes(name: string, cycle: number, frames: readonly Frame[]): string {
  const pct = (t: number) => `${((t / cycle) * 100).toFixed(4)}%`
  const body = frames.map(([t, css]) => `${pct(t)} { ${css} }`).join(' ')
  return `@keyframes ${name} { 0% { ${frames[0]![1]} } ${body} 100% { ${frames[frames.length - 1]![1]} } }`
}

// Clawd, Claude Code's mascot, on the same 17x10 grid the app's own pixel art uses (body, side stubs, four legs, tall eyes).
const CELL = 3
const mascot = (cls: string, closed = false) => {
  const px = (x: number, y: number, w = 1, h = 1, fill = MASCOT) =>
    `<rect x="${x * CELL}" y="${y * CELL}" width="${w * CELL}" height="${h * CELL}" fill="${fill}"/>`
  const eyes = closed
    ? px(4, 3, 3, 1, CLAWD_EYE) + px(12, 3, 3, 1, CLAWD_EYE)
    : px(5, 2, 1, 2, CLAWD_EYE) + px(13, 2, 1, 2, CLAWD_EYE)
  // Integer cells, no shape-rendering, no nested animated arm: the plainest markup, like the dans notes that do show in Desktop.
  return `<g class="${cls}" opacity="0">
    ${px(2, 0, 13, 8)}${px(0, 4, 2, 2)}${px(15, 4, 2, 2)}
    ${px(2, 8)}${px(4, 8)}${px(12, 8)}${px(14, 8)}${px(2, 9)}${px(4, 9)}${px(12, 9)}${px(14, 9)}${eyes}
  </g>`
}

const bubble = (cls: string, cx: number, cy: number, text: string) => {
  return `<g class="${cls}" opacity="0">
    <text x="${cx}" y="${cy + 4.5}" text-anchor="middle" class="bubble">${text}</text>
  </g>`
}

const sword = (cls: string, dir: 1 | -1) =>
  `<g class="${cls}" opacity="0"><line x1="0" y1="0" x2="${dir * 30}" y2="-6" stroke="${PALETTE.cream}" stroke-width="2" stroke-linecap="round"/>` +
  `<line x1="${dir * 4}" y1="-5" x2="${dir * 4}" y2="5" stroke="${PALETTE.gold}" stroke-width="3"/></g>`

const say = (cls: string, from: number, to: number): Track => ({ cls, frames: [[from - 0.01, 'opacity:0'], [from + 0.25, 'opacity:1'], [to, 'opacity:1'], [to + 0.3, 'opacity:0']] })

// Bottom-right corner (top-right sits under the window buttons); the cast group is scaled 1.6x and lifted 150 units off the bottom edge.
// Tag '.aa' (typed out to '.armada' now and then): right end x -64, baseline 110; '.armada' spans roughly x -210..-64, y 92..110. Cast coordinates below are before CAST_DX/DY.
type SketchDef = { markup: string; tracks: Track[] }

const clash = (base: number, a: number, b: number) =>
  [0, 1, 2, 3, 4, 5, 6, 7].map(i => [1.7 + i * 0.6, `opacity:1;transform:translate(${base}px,98px) rotate(${i % 2 ? b : a}deg)`] as Frame)

const DEFS: Record<Sketch, SketchDef> = {
  duello: {
    markup: mascot('m0') + sword('ms0', 1) + sword('as0', -1) +
      `<text class="spark0 spark" x="-196" y="96" text-anchor="middle" opacity="0">✦</text>` +
      bubble('b0a', -220, 50, 'Hazır ol, armada!') + bubble('b0b', -160, 50, 'Önce bir commit at!') + bubble('b0c', -220, 50, 'Berabere. Çay?'),
    tracks: [
      { cls: 'm0', frames: [[0, hide(-380, 86)], [0.4, show(-370, 86)], [1.3, show(-265, 86)], [7.6, show(-265, 86)], [8.6, hide(-380, 86)]] },
      { cls: 'ms0', frames: [[1.3, 'opacity:0;transform:translate(-223px,98px) rotate(-60deg)'], ...clash(-223, -30, 12), [6.8, 'opacity:1;transform:translate(-223px,98px) rotate(-30deg)'], [7.2, 'opacity:0;transform:translate(-223px,98px) rotate(-60deg)']] },
      { cls: 'as0', frames: [[1.3, 'opacity:0;transform:translate(-168px,98px) rotate(60deg)'], ...clash(-168, 30, -12), [6.8, 'opacity:1;transform:translate(-168px,98px) rotate(30deg)'], [7.2, 'opacity:0;transform:translate(-168px,98px) rotate(60deg)']] },
      { cls: 'spark0', frames: [1.7, 2.9, 4.1, 5.3].flatMap(t => [[t + 0.25, 'opacity:0'], [t + 0.35, 'opacity:1'], [t + 0.55, 'opacity:0']] as Frame[]) },
      say('b0a', 1.5, 3.0),
      say('b0b', 3.3, 4.9),
      say('b0c', 5.3, 7.3),
    ],
  },
  dans: {
    markup: `<path class="n1 note" d="M-172 92a4 3 0 1 1-1-3V76h6v3h-5z" opacity="0"/><path class="n2 note" d="M-124 84a4 3 0 1 1-1-3V68h12v13a4 3 0 1 1-1-3V72h-10z" opacity="0"/>` +
      bubble('b1a', -170, 50, 'Derleme bitti, dans!'),
    tracks: [
      { cls: 'tag', frames: [[0, 'transform:none'], ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => [0.4 + i * 0.45, `transform:translateY(${i % 2 ? 0 : -7}px) rotate(${i % 2 ? 9 : -9}deg)`] as Frame), [5.2, 'transform:none']] },
      { cls: 'n1', frames: [[0.4, hide(0, 0)], [0.8, show(0, -4)], [3.5, show(-6, -34)], [4.2, hide(-8, -44)]] },
      { cls: 'n2', frames: [[1.2, hide(0, 0)], [1.6, show(0, -4)], [4.4, show(6, -32)], [5.0, hide(8, -42)]] },
      say('b1a', 1.4, 4.4),
    ],
  },
  uyku: {
    markup: mascot('m2', true) +
      `<text class="z1 zz" x="-186" y="80" opacity="0">z</text><text class="z2 zz" x="-178" y="72" opacity="0">z</text><text class="z3 zz big" x="-168" y="62" opacity="0">Z</text>` +
      bubble('b2a', -240, 50, '5 dk daha…'),
    tracks: [
      { cls: 'm2', frames: [[0, hide(-380, 86)], [0.4, show(-370, 86)], [2.2, show(-206, 86)], [2.8, show(-206, 84, 'rotate(9deg)')], [8.4, show(-206, 84, 'rotate(9deg)')], [8.8, show(-220, 86)], [9.8, hide(-380, 86)]] },
      { cls: 'z1', frames: [[3.0, hide(0, 0)], [3.4, show(0, 0)], [5.0, show(4, -14)], [5.5, hide(6, -18)]] },
      { cls: 'z2', frames: [[3.8, hide(0, 0)], [4.2, show(0, 0)], [5.8, show(4, -14)], [6.3, hide(6, -18)]] },
      { cls: 'z3', frames: [[4.6, hide(0, 0)], [5.0, show(0, 0)], [6.6, show(4, -14)], [7.1, hide(6, -18)]] },
      say('b2a', 6.0, 8.0),
    ],
  },
  selam: {
    markup: mascot('m3') + bubble('b3a', -180, 50, 'Selam! Kod nasıl gidiyor?'),
    tracks: [
      { cls: 'm3', frames: [[0, hide(-140, 134)], [0.5, show(-140, 118)], ...[0, 1, 2, 3, 4, 5].map(i => [0.9 + i * 0.35, show(-140, i % 2 ? 118 : 110)] as Frame), [4.8, show(-140, 118)], [5.4, hide(-140, 134)]] },
      say('b3a', 1.0, 4.4),
    ],
  },
}

// mulberry32: tiny seeded PRNG so one scene string always draws the same schedule.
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

type Timed = Track & { cycle: number; delay: number }

function schedule(seed: number, play: Play | undefined): { markup: string; timed: Timed[] } {
  const rand = rng(seed)
  const shuffled = [...SKETCHES].sort(() => rand() - 0.5)
  // One sketch per scene: Desktop's frame stops every animation past ~32-64 of them (all four sketches made 33 with the clouds and tag).
  const name = play === undefined || play === 'hepsi' ? shuffled[0]! : play
  const cycle = Math.round(GAP_MIN_S + rand() * (GAP_MAX_S - GAP_MIN_S))
  const delay = play === undefined ? LEAD_S : PLAY_DELAY_S
  return { markup: DEFS[name].markup, timed: DEFS[name].tracks.map(t => ({ ...t, cycle, delay })) }
}

function sketchLayer(seed: number, play: Play | undefined): { markup: string; css: string } {
  const { markup, timed } = schedule(seed, play)
  const css = timed.map(({ cls, frames, cycle, delay }) => `${keyframes(`k-${cls}`, cycle, frames)}
    .${cls} { animation: k-${cls} ${cycle}s ease-in-out ${delay}s infinite both; }
    `).join('')
  return { markup, css }
}

// --- aurora ---------------------------------------------------------------
// Northern-lights curtains across the top band (the user drew it 2026-11-15; the drifting clouds looked poor).
// Each is a wavy band filled with a vertical gradient fading at both edges, so no blur filter is needed;
// it sways, stretches and breathes from its own bottom edge. Visible top is y~140 on a wide window (slice crops the top).
const RIBBONS = [
  { id: 'au1', color: '#4fe0a8', alpha: 0.42, base: 330, h: 190, amp: 38, period: 900, phase: 0.0, s: 13, dx: -90, sy: 1.3, skew: -6 },
  { id: 'au2', color: '#36c2b4', alpha: 0.36, base: 380, h: 150, amp: 30, period: 700, phase: 2.1, s: 17, dx: 110, sy: 1.2, skew: 5 },
  { id: 'au3', color: '#7fe8c0', alpha: 0.3, base: 280, h: 120, amp: 26, period: 560, phase: 4.0, s: 11, dx: -60, sy: 1.4, skew: 8 },
  { id: 'au4', color: '#9b8cf0', alpha: 0.22, base: 250, h: 110, amp: 34, period: 1100, phase: 1.2, s: 19, dx: 80, sy: 1.25, skew: -4 },
] as const

const RIBBON_FROM = -300
const RIBBON_TO = VIEW_W + 300
const RIBBON_STEP = 40
// Smooth wavy bands: the user preferred these to curtains of vertical rays (2026-11-15).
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
  <path class="${r.id} ribbon" d="${ribbonPath(r)}" fill="url(#${r.id}-g)"/>`).join('')
const AURORA_CSS = `${RIBBONS.map(r => `.${r.id} { transform-origin: ${VIEW_W / 2}px ${r.base}px; }
    @keyframes k-${r.id} { 0% { transform: none; opacity: 0.55; } 50% { transform: translateX(${r.dx}px) scaleY(${r.sy}) skewX(${r.skew}deg); opacity: 1; } 100% { transform: translateX(${-r.dx / 2}px) scaleY(0.9); opacity: 0.7; } }
    .${r.id} { animation: k-${r.id} ${r.s}s ease-in-out infinite alternate; }`).join('\n    ')}
    `

// Film grain without a filter: a fixed tile of faint light and dark specks. The tile is drawn once and reused,
// unlike the feTurbulence grain that repainted under every animated frame.
const GRAIN_TILE = 96
const GRAIN_SPECKS = 420
const GRAIN = (() => {
  const rand = rng(37)
  return Array.from({ length: GRAIN_SPECKS }, (_, i) => {
    const light = i % 2 === 0
    const a = (light ? 0.05 + rand() * 0.09 : 0.1 + rand() * 0.16).toFixed(2)
    return `<rect x="${Math.floor(rand() * GRAIN_TILE)}" y="${Math.floor(rand() * GRAIN_TILE)}" width="1" height="1" fill="${light ? '#b9dad4' : PALETTE.deep}" fill-opacity="${a}"/>`
  }).join('')
})()
const GRAIN_DEFS = `
    <pattern id="grain" width="${GRAIN_TILE}" height="${GRAIN_TILE}" patternUnits="userSpaceOnUse">${GRAIN}</pattern>`

// Now and then 'rmad' is typed into the middle of '.aa' (.a|a) and deleted again; the last 'a' never moves, so the caret sits just left of it.
const TYPE_CYCLE_S = 15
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

// The tag rests gold and briefly warms to cream once per cycle; reduced motion holds everything still and hides the cast.
const STYLE = (motion: string) => `
  <style>
    .aa { font-family: ${TAG_FONT}; font-size: 40px; letter-spacing: 1px; }
    .shine { fill: ${PALETTE.gold}; }
    .aa-glow { fill: ${PALETTE.cream}; opacity: 0.18; }
    .tag { transform-box: fill-box; transform-origin: 50% 100%; }
    .bubble { font-family: ${BUBBLE_FONT}; font-size: 12px; fill: ${PALETTE.cream}; }
    .spark, .note, .zz { font-family: ${BUBBLE_FONT}; font-size: 16px; fill: ${PALETTE.cream}; }
    .zz.big { font-size: 20px; }
    ${motion ? `
    .shine { animation: shimmer 14s ease-in-out infinite; }
    @keyframes shimmer { 0%, 70%, 100% { fill: ${PALETTE.gold}; } 85% { fill: ${PALETTE.cream}; } }
    ${motion}
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }` : ''}
  </style>`

// Like the official theme-examples scenes: one fixed SVG whose CSS keyframes run in Desktop's isInteractive frame,
// no filters (an feTurbulence layer repainted under every animated frame cost ~155 ms each, measured 2026-11-15).
// Every official scene is plain ASCII; with ı, Ç, ♪ in the sketches Desktop's frame held the whole scene still (2026-11-15),
// and 2.1.328 refuses a character reference other than &amp; &lt; &gt; &quot; &apos; (2026-11-21), so letters fold to ASCII.
const PLAIN: Record<string, string> = { ı: 'i', İ: 'I', ş: 's', Ş: 'S', ğ: 'g', Ğ: 'G', ü: 'u', Ü: 'U', ö: 'o', Ö: 'O', ç: 'c', Ç: 'C', '…': '...', '✦': '*' }
const ascii = (svg: string) => svg.replace(/[^ -]/gu, c => PLAIN[c] ?? '')

export function sceneSvg(variant: Variant, seed = 1, play?: Play): string {
  const still = variant === 'durgun'
  const cast = still ? { markup: '', css: '' } : sketchLayer(seed, play)
  const motion = still ? '' : AURORA_CSS + TYPE_CSS + cast.css
  return ascii(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" width="100%" height="100%" preserveAspectRatio="xMaxYMax slice">${STYLE(motion)}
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
  <g transform="translate(${VIEW_W} ${VIEW_H}) scale(${CAST_SCALE}) translate(0,-150)">
    <g class="tag"><g class="shine">${tagMarkup(still)}</g></g>
    <g transform="translate(${CAST_DX} ${CAST_DY})">${cast.markup}</g>
  </g>
</svg>`)
}

// Old names (saved in $.store before 2026-11-15) still work: aurora was the moving look, tam and sakin the still ones.
const ALIASES: Record<string, Variant> = { 'canlı': 'canli', aurora: 'canli', tam: 'durgun', sakin: 'durgun' }

export function parseVariant(args: string): Variant | 'kapat' | undefined {
  const word = args.trim().toLocaleLowerCase('tr')
  if (word === 'kapat') return 'kapat'
  return VARIANTS.find(v => v === word) ?? ALIASES[word]
}

// Scene id: armada-<variant>-<seed>[-<play>]; letters, digits and '-' only.
export const sceneId = (variant: Variant, seed: number, play?: Play) => `armada-${variant}-${seed}${play ? `-${play}` : ''}`

export function parseScene(scene: string): { variant: Variant; seed: number; play?: Play } | undefined {
  const m = /^armada-(canli|durgun)(?:-(\d+))?(?:-([a-z]+))?$/.exec(scene)
  if (!m) return undefined
  const play = m[3] === 'hepsi' ? 'hepsi' : SKETCHES.find(s => s === m[3])
  if (m[3] !== undefined && play === undefined) return undefined
  return { variant: m[1] as Variant, seed: Number(m[2] ?? 1), play }
}
