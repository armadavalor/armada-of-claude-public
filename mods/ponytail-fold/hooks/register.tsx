import { atom, read, update } from 'claude-code'
import type { RenderNode, Register } from 'claude-code'
import { keyOf, kids } from './bar'

const isOpen = atom({ plugin: 'ponytail-fold', key: 'isOpen' } as const, false)

/** ponytail's own row is the one holding its Board button; ours holds the fold arrow. */
const PONY_MARK = 'board'
const FOLD_KEY = 'fold'

const holds = (n: RenderNode, key: string): boolean => keyOf(n) === key || kids(n).some(c => holds(c, key))

/** The rows that share the one prompt row: arrow and keep-warm on the left, the hub on the right. */
const LEFT_MARKS = [FOLD_KEY, 'keep-warm']
const RIGHT_MARK = 'hub-toggle'

type Row = { readonly tree: RenderNode }
type Layout<R> = { above: R[]; left: R[]; right: R[]; below: R[] }

/** The band as the fold lays it: other rows above, the shared row, ponytail's row below it only while open; the arrow goes without ponytail. */
export function arrange<R extends Row>(rows: readonly R[], open: boolean): Layout<R> {
  const pony = rows.filter(r => holds(r.tree, PONY_MARK))
  const rest = rows.filter(r => !pony.includes(r) && (pony.length > 0 || !holds(r.tree, FOLD_KEY)))
  const left = LEFT_MARKS.flatMap(k => rest.filter(r => holds(r.tree, k)))
  const right = rest.filter(r => holds(r.tree, RIGHT_MARK) && !left.includes(r))
  const above = rest.filter(r => !left.includes(r) && !right.includes(r))
  // Kept from the top when the band runs past its limits: ponytail's tall row goes first, never keep-warm or the arrow.
  return { above, left, right, below: open ? pony : [] }
}

// Since 2.1.32x each plugin draws its own band row (AbovePrompt is asked per plugin) and the engine stacks them
// (AbovePromptList). The arrow is our own row; here the arrow, keep-warm and hub rows are drawn one by one and
// laid side by side in one row (the old single bar line), and ponytail's row is folded.
export const register: Register = on => {
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const open = await read($, isOpen)
    const { Box, Button } = $.ui.resolve(e)
    return (
      <Box>
        <Button key={FOLD_KEY} label={open ? '▼ ponytail' : '▲ ponytail'} onPress={() => update($, isOpen, x => !x)} />
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePromptList' }, async ($, e, next) => {
    const { above, left, right, below } = arrange(e.props.rows, await read($, isOpen))
    if (left.length + right.length < 2) return next({ ...e, props: { ...e.props, rows: [...above, ...left, ...right, ...below] } })
    const draw = (rows: typeof above) => next({ ...e, props: { ...e.props, rows } })
    const each = (rows: typeof above) => Promise.all(rows.map(r => draw([r])))
    const { Box } = $.ui.resolve(e)
    const [top, l, r, bottom] = await Promise.all([above.length ? draw(above) : null, each(left), each(right), below.length ? draw(below) : null])
    return (
      <Box flexDirection="column">
        {top}
        <Box key="bar" flexDirection="row" justifyContent="space-between" alignItems="center">
          <Box key="bar-left" flexDirection="row" gap={2} alignItems="center">{l}</Box>
          <Box key="bar-right" flexDirection="row" gap={1} alignItems="center">{r}</Box>
        </Box>
        {bottom}
      </Box>
    )
  }).catch(($, e, next) => next(e))
}
