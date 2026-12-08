// Hub suggestion row + the context warning row for the band. Pure: callbacks come in from register.tsx.
import type { Elements, RenderSurface } from 'claude-code'

import type { Suggestion } from './habits'

type El = Elements[RenderSurface]

export type BriefActions = { readonly apply: () => void; readonly skip: () => void }

export const CONTEXT_HIGH_TEXT = 'Bağlam 150k’yı geçti: görev bittiyse /clear, sürecekse /compact <korunacak>.'

/** The day's one suggestion on a single line: 💡 text, Uygula, Geç. */
export function suggestionRow(el: El, s: Suggestion | null, act: BriefActions) {
  if (!s) return null
  const { Box, Text, Button } = el
  return (
    <Box key="suggestion" gap={1}>
      <Text wrap="truncate-end">{`💡 ${s.text}`}</Text>
      <Button key="brief-apply" label={`Uygula: ${s.applyLabel}`} onPress={act.apply} />
      <Button key="brief-skip" plain label="Geç" onPress={act.skip} />
    </Box>
  )
}

export const contextHighRow = (el: El) => <el.Text key="armada-context" color="warning">{`⚠ ${CONTEXT_HIGH_TEXT}`}</el.Text>
