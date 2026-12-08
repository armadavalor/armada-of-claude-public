import type { RenderNode } from 'claude-code'

// Bar row helpers for the mods' prompt rows (armada, cache-tax, ponytail-fold; same file in each, keep them equal).
// Since 2.1.32x AbovePrompt is asked once per plugin, so next(e) holds only this plugin's own row: each mod draws its own row,
// and ponytail-fold's AbovePromptList hook lays the arrow, keep-warm and hub rows side by side in one line.
// Layout: <Box key="bar"> <Box key="bar-left">…</Box> <Box key="bar-right">…</Box> </Box>.

type Node = Exclude<RenderNode, string>
type Loose = { key?: unknown; children?: RenderNode[]; props?: { key?: unknown; children?: RenderNode[] } }

export const keyOf = (n: RenderNode | null | undefined | false): string =>
  !n || typeof n === 'string' ? '' : String((n as Loose).key ?? (n as Loose).props?.key ?? '')
export const kids = (n: RenderNode): RenderNode[] =>
  typeof n === 'string' ? [] : [(n as Loose).children ?? (n as Loose).props?.children ?? []].flat()

/** A mod's `<Box flexDirection="column">{mine}{below}</Box>` wrapper: no key, no other prop. */
export const isStack = (n: RenderNode): boolean => {
  if (typeof n === 'string' || n.type !== 'Box') return false
  const props = Object.entries(n.props ?? {}).filter(([k]) => k !== 'children')
  return keyOf(n) === '' && props.length === 1 && props[0]?.[0] === 'flexDirection' && props[0]?.[1] === 'column'
}

const box = (props: Record<string, string | number>, children: RenderNode[]): Node =>
  ({ type: 'Box', props, children }) as Node

/** The shared row from its two halves. */
export const barRow = (left: RenderNode[], right: RenderNode[]): Node =>
  box({ key: 'bar', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, [
    box({ key: 'bar-left', flexDirection: 'row', gap: 2, alignItems: 'center' }, left),
    box({ key: 'bar-right', flexDirection: 'row', gap: 1, alignItems: 'center' }, right),
  ])

/** `below` with `part` laid into the bar row's left (appended) or right (prepended) half; a new row last when none is there. */
export function withBar(below: RenderNode | undefined, part: RenderNode, side: 'left' | 'right'): RenderNode {
  const slot = `bar-${side}`
  let isPut = false
  const put = (n: RenderNode): RenderNode => {
    if (isPut || typeof n === 'string') return n
    if (keyOf(n) === slot) {
      isPut = true
      return { ...n, children: side === 'left' ? [...kids(n), part] : [part, ...kids(n)] } as Node
    }
    if (!isStack(n) && keyOf(n) !== 'bar') return n
    const next = kids(n).map(put)
    return isPut ? ({ ...n, children: next } as Node) : n
  }
  const out = below === undefined ? undefined : put(below)
  if (isPut) return out as RenderNode
  const row = side === 'left' ? barRow([part], []) : barRow([], [part])
  return below === undefined ? row : box({ flexDirection: 'column' }, [below, row])
}
