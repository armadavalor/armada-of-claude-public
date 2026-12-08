import type { Register, ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'
import { parseScene, parseVariant, PALETTE, sceneId, sceneSvg, SKETCHES, type Play, type Variant } from './scene'

const PLUGIN = 'armada-tema'
const STORE_KEY = 'variant'
const DEFAULT_VARIANT: Variant = 'canli'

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

const newSeed = () => Math.floor(Math.random() * 1e9)
const randomSketch = () => SKETCHES[Math.floor(Math.random() * SKETCHES.length)]!
const ANIMATED: readonly string[] = ['canli']

export function look(variant: Variant, play?: Play): ThemeSetArgs {
  return {
    colors: theme,
    // Light glass like the official scenes (0.3-0.55): at 0.72 with blur 18 the panels hid the sketches and .aa.
    backdrop: { scene: sceneId(variant, newSeed(), play), glass: { blur: 6, tint: PALETTE.dark, opacity: 0.38 } },
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: PLUGIN, description: 'Armada teması: canli (dalgalanan teal + skeçler) / durgun (aynı görünüm, hareketsiz) / kapat / degistir (aç-kapat) / oyna [skeç]', argumentHint: '[canli|durgun|kapat|degistir|oyna]' })
    // The pick lasts across sessions: kapat stays off, nothing saved yet means canli.
    const saved = parseVariant(String((await $.store.get(STORE_KEY)) ?? '')) ?? DEFAULT_VARIANT
    if (saved === 'kapat') return next(e)
    if (UNPAINTED[0] !== undefined) $.ui.toast(UNPAINTED[0])
    await $.theme.set(look(saved))
    return next(e)
  })

  on('command.run', { command: PLUGIN }, async ($, e) => {
    const [word = '', name = ''] = e.args.trim().toLowerCase().split(/\s+/)
    if (word === 'oyna') {
      const current = parseVariant(String((await $.store.get(STORE_KEY)) ?? '')) ?? DEFAULT_VARIANT
      if (current === 'kapat' || !ANIMATED.includes(current)) return { text: `Skeçler \`canli\`'da oynar (şu an **${current}**).` }
      const play = SKETCHES.find(s => s === name) ?? 'hepsi'
      const set = await $.theme.set(look(current, play))
        const said = play === 'hepsi' ? 'Rastgele bir skeç, hemen.' : `Skeç: **${play}**.`
      return { text: set.isDrawn ? said : `${said} Çizilmedi: ${set.reason}` }
    }
    // degistir: toggle, kapat when on, canli when off.
    const current = parseVariant(String((await $.store.get(STORE_KEY)) ?? '')) ?? DEFAULT_VARIANT
    const choice = word === 'degistir' || word === 'değiştir' ? (current === 'kapat' ? DEFAULT_VARIANT : 'kapat') : parseVariant(word)
    if (choice === undefined) {
      return { text: `Armada teması: şu an **${current}**. Seçenekler: \`/${PLUGIN} canli\`, \`/${PLUGIN} durgun\`, \`/${PLUGIN} kapat\`, \`/${PLUGIN} oyna [${SKETCHES.join('|')}]\`.` }
    }
    await $.store.set(STORE_KEY, choice)
    if (choice === 'kapat') {
      await $.theme.clear()
      return { text: 'Armada teması kapatıldı. Açmak için `/armada-tema canli`.' }
    }
    // Picking an animated look shows a sketch at once; the rest then come on their own.
    const set = await $.theme.set(look(choice, ANIMATED.includes(choice) ? randomSketch() : undefined))
    return { text: set.isDrawn ? `Armada teması: **${choice}**.` : `Armada teması **${choice}** kaydedildi; çizilmedi: ${set.reason}` }
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    const scene = parseScene(e.props.scene)
    if (e.props.plugin !== PLUGIN || scene === undefined || (e.surface !== 'desktop' && e.surface !== 'mobile')) {
      return next(e)
    }
    const { Svg } = $.ui.resolve(e)
    // isInteractive, as in the official theme-examples: Desktop draws it in a frame that runs the scene's CSS keyframes.
    // ASCII alt: with ş in it the scene stood still in Desktop; the same scene with an ASCII alt moved (2026-11-15).
    // The source stays the same between renders (a new source reloads the frame and restarts the animation).
    return <Svg isInteractive source={sceneSvg(scene.variant, scene.seed, scene.play)} alt="Armada: dark teal backdrop, .aa tag bottom right" />
  })
}
