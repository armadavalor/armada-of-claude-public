import { test, expect } from 'claude-code/testing'
import type { RenderElement, RenderNode } from 'claude-code'
import { barRow, keyOf, kids, withBar } from './bar'
import { arrange } from './register'

const bandProps = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} }

const t = (key: string, text: string) => ({ type: 'Text', props: { key }, children: [text] }) as RenderNode
const column = (...children: RenderNode[]) => ({ type: 'Box', props: { flexDirection: 'column' }, children }) as RenderNode
const find = (n: RenderNode, key: string): RenderNode | undefined =>
  keyOf(n) === key ? n : kids(n).map(c => find(c, key)).find(Boolean)

const mark = (key: string, text: string) => ({ type: 'Box', key, props: {}, children: [text] }) as RenderNode
const row = (plugin: string, ...children: RenderNode[]) => ({ plugin, tree: { type: 'Box', key: `${plugin}-row`, props: {}, children } as RenderElement })
const PONY = row('ponytail', mark('board', 'Board'))
const FOLD = row('ponytail-fold', mark('fold', '▲ ponytail'))
const CACHE = row('cache-tax', mark('keep-warm', 'kapalı'))
const HUB = row('armada', mark('hub-toggle', '⌂ hub'))
const OTHER = row('kovan', mark('kovan', 'kovan'))

// 2.1.32x: AbovePrompt is asked once per plugin, so ponytail's band never reaches our next(e); the engine
// stacks the per-plugin rows in AbovePromptList, where the fold hides ponytail's row.
for (const surface of ['terminal', 'desktop'] as const) {
  test(`per-plugin rows on ${surface}: the arrow row shows, ponytail's row folds and opens`, async ($, on) => {
    // Stands for ponytail: another plugin's own row, holding its Board button.
    on('ui.render', ($, e) => {
      const { Box, Button } = $.ui.resolve(e)
      return <Box><Button key="board" label="Board" onPress={() => undefined} /></Box>
    })
    const ui = await $.ui.mount({ plugin: 'ponytail-fold', surface, component: 'AbovePrompt', props: bandProps })
    expect(await ui.find({ type: 'Button', key: 'fold', text: '▲ ponytail' })).toBeDefined()
    expect(await ui.find({ text: 'Board' })).toBeUndefined()

    await ui.press({ key: 'fold' })
    expect(await ui.find({ type: 'Button', key: 'fold', text: '▼ ponytail' })).toBeDefined()
    expect(await ui.find({ text: 'Board' })).toBeDefined()
  })
}

const names = (rs: readonly { plugin: string }[]) => rs.map(r => r.plugin)

test('arrange: arrow, keep-warm and hub share one row; ponytail below it only while open', () => {
  const open = arrange([PONY, HUB, FOLD, OTHER, CACHE], true)
  expect([names(open.above), names(open.left), names(open.right), names(open.below)])
    .toEqual([['kovan'], ['ponytail-fold', 'cache-tax'], ['armada'], ['ponytail']])
  expect(names(arrange([PONY, FOLD, CACHE, HUB], false).below)).toEqual([])
  // Without ponytail the arrow goes; the rest still share the row.
  const bare = arrange([FOLD, CACHE, HUB], true)
  expect([names(bare.left), names(bare.right), names(bare.below)]).toEqual([['cache-tax'], ['armada'], []])
})

// The live bug: the engine stacked the hub, keep-warm and arrow rows as three lines (CC 2.1.325 desktop).
for (const surface of ['terminal', 'desktop'] as const) {
  test(`band list on ${surface}: hub, keep-warm and the arrow draw on one horizontal row`, async $ => {
    const props = { ...bandProps, rows: [HUB, CACHE, FOLD, PONY, OTHER] }
    const ui = await $.ui.mount({ plugin: 'ponytail-fold', surface, component: 'AbovePromptList', props })
    const tree = (await ui.drawn()) as RenderNode
    const bar = find(tree, 'bar')
    expect(bar).toBeDefined()
    const holds = (n: RenderNode, key: string): boolean => keyOf(n) === key || kids(n).some(c => holds(c, key))
    expect(['fold', 'keep-warm', 'hub-toggle'].every(k => holds(bar as RenderNode, k))).toBe(true)
    expect((bar as { props: { flexDirection?: string } }).props.flexDirection).toBe('row')
    expect(holds(tree, 'board')).toBe(false)
    expect(holds(tree, 'kovan')).toBe(true)
  })
}

test('fold innermost: the outer mods lay their parts into its one row, never a second one', () => {
  const fold = column(t('ponytail-band', 'pony'), barRow([t('fold', '▲')], []))
  const out = withBar(withBar(fold, t('cache-tax', 'cache'), 'left'), t('hub', 'hub'), 'right')
  const bar = find(out, 'bar')
  expect(bar && kids(bar).map(h => kids(h).map(keyOf))).toEqual([['fold', 'cache-tax'], ['hub']])
  expect(kids(out).map(keyOf)).toEqual(['ponytail-band', 'bar'])
})

test('no bar row below: a new one goes last; nothing below: the row alone', () => {
  const out = withBar(t('other', 'x'), t('hub', 'hub'), 'right')
  expect(kids(out).map(keyOf)).toEqual(['other', 'bar'])
  expect(keyOf(withBar(undefined, t('hub', 'hub'), 'right'))).toBe('bar')
})
