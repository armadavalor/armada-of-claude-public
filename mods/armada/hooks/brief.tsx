// The hub's one suggestion. Pure: callbacks come in from register.tsx.
import type { Elements, RenderSurface } from 'claude-code'

import type { Suggestion } from './habits'

type El = Elements[RenderSurface]

export type BriefActions = { readonly apply: () => void; readonly skip: () => void }

/** The only framed block of the pane, so it is the one thing that stands out; the buttons drop under the text on a narrow pane. */
export function suggestionRow(el: El, s: Suggestion | null, act: BriefActions) {
  if (!s) return null
  const { Box, Text, Button } = el
  return (
    <Box key="suggestion" flexDirection="column" borderStyle="round" borderColor="warning" paddingX={1}>
      <Text>{s.text}</Text>
      <Box gap={1}>
        <Button key="brief-apply" label={`Apply: ${s.applyLabel}`} onPress={act.apply} />
        <Button key="brief-skip" plain dimColor label="Skip" onPress={act.skip} />
      </Box>
    </Box>
  )
}
