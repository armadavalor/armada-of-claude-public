import type { Register, ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'
import { parseScene, parseVariant, PALETTE, sceneId, sceneSvg, type Variant } from './scene'

const PLUGIN = 'armada-theme'
const STORE_KEY = 'variant'
const DEFAULT_VARIANT: Variant = 'live'

// Dark-only look: surfaces stay close to the deep teal so gold and role text keep contrast (no blocking problems).
const { theme, problems } = makeColors({
  label: 'Armada',
  only: 'dark',
  roles: { accent: PALETTE.gold, danger: '#e07a63', success: '#7cc49a', warning: '#e3b04f', pro: '#b3a2e0' },
  dark: {
    gray: {
      anchors: {
        'surface-0': PALETTE.dark,
        'surface-1': '#112d2b',
        'surface-2': '#143633',
        'surface-3': '#163a37',
        'text-primary': '#f7ecd4',
        'text-secondary': '#e0cfaa',
        'text-muted': '#c2b190',
      },
    },
  },
})

export const UNPAINTED = problems.filter(line => line.startsWith("Desktop won't paint"))

export function look(variant: Variant): ThemeSetArgs {
  return {
    colors: theme,
    // Light glass like the official scenes (0.3-0.55): at 0.72 with blur 18 the panels hid .aa.
    backdrop: { scene: sceneId(variant), glass: { blur: 6, tint: PALETTE.dark, opacity: 0.38 } },
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: PLUGIN, description: 'Armada theme: live (.armada types itself out now and then) / still (same picture, no motion) / off / toggle (on-off)', argumentHint: '[live|still|off|toggle]' })
    // The pick lasts across sessions: off stays off, nothing saved yet means live.
    const saved = parseVariant(String((await $.store.get(STORE_KEY)) ?? '')) ?? DEFAULT_VARIANT
    if (saved === 'off') return next(e)
    if (UNPAINTED[0] !== undefined) $.ui.toast(UNPAINTED[0])
    await $.theme.set(look(saved))
    return next(e)
  })

  on('command.run', { command: PLUGIN }, async ($, e) => {
    const word = e.args.trim().toLowerCase()
    // toggle: toggle, off when on, live when off.
    const current = parseVariant(String((await $.store.get(STORE_KEY)) ?? '')) ?? DEFAULT_VARIANT
    const choice = word === 'toggle' ? (current === 'off' ? DEFAULT_VARIANT : 'off') : parseVariant(word)
    if (choice === undefined) {
      return { text: `Armada theme: **${current}** now. Options: \`/${PLUGIN} live\`, \`/${PLUGIN} still\`, \`/${PLUGIN} off\`.` }
    }
    await $.store.set(STORE_KEY, choice)
    if (choice === 'off') {
      await $.theme.clear()
      return { text: 'Armada theme is off. Turn it on with `/armada-theme live`.' }
    }
    const set = await $.theme.set(look(choice))
    return { text: set.isDrawn ? `Armada theme: **${choice}**.` : `Armada theme **${choice}** saved; not drawn: ${set.reason}` }
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    const variant = parseScene(e.props.scene)
    if (e.props.plugin !== PLUGIN || variant === undefined || (e.surface !== 'desktop' && e.surface !== 'mobile')) {
      return next(e)
    }
    const { Svg } = $.ui.resolve(e)
    // isInteractive, as in the official theme-examples: Desktop draws it in a frame that runs the scene's CSS keyframes.
    // ASCII alt: with a non-ASCII letter in it the scene stood still in Desktop; the same scene with an ASCII alt moved (2026-11-15).
    // The source stays the same between renders (a new source reloads the frame and restarts the animation).
    return <Svg isInteractive source={sceneSvg(variant)} alt="Armada: dark teal backdrop, .aa tag bottom right" />
  })
}
