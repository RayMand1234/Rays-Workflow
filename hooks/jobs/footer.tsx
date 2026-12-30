// key bar at the bottom of each screen: key caps and what they do. Hints only; the Buttons own the hotkeys.
import type { Ui } from './look'

export type Hint = [keys: string, label: string]

export function footer({ Box, Text }: Ui, hints: Hint[]) {
  return (
    <Box gap="md" flexWrap="wrap">
      {hints.map(([keys, label]) => (
        <Box key={`hint-${label}`} gap="sm">
          <Text backgroundColor="userMessageBackground" bold> {keys} </Text>
          <Text dimColor>{label}</Text>
        </Box>
      ))}
    </Box>
  )
}

// A screen: its body scrolls, the key bar stays pinned to the pane's bottom row.
export function screen(ui: Ui, body: unknown, hints: Hint[]) {
  return (
    <ui.Box flexDirection="column">
      <ui.Box overflowY="scroll" flexDirection="column" gap="sm" paddingRight={3}>{body}</ui.Box>
      {footer(ui, hints)}
    </ui.Box>
  )
}
