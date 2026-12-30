// full-screen log: a stage filter on top, then the lines. Escape goes back.
import type { StageName } from '../../types'
import { screen } from './footer'
import { linesOf } from './look'
import type { Run, Ui } from './look'

export type LogScreen = { run: Run; stage: StageName | null; onStage: (stage: StageName | null) => void }

const clock = (at: number) => new Date(at).toISOString().slice(11, 16)

export function logScreen({ Box, Text, Button }: Ui, s: LogScreen) {
  const lines = linesOf(s.run, s.run.log, s.stage)
  const pick = (stage: StageName | null) => () => s.onStage(stage)
  const names = [null, ...s.run.stages.map(one => one.name)]
  const at = names.indexOf(s.stage)
  const step = (by: number) => pick(names[Math.min(names.length - 1, Math.max(0, at + by))] ?? null)
  return screen({ Box, Text, Button } as Ui, [
      <Box key="title" justifyContent="space-between">
        <Text><Text bold>#{s.run.issue}</Text> <Text bold color="claude">{s.run.title}</Text> <Text dimColor>· log</Text></Text>
        <Text dimColor>Esc: back</Text>
      </Box>,
      <Box key="filter" gap="sm" flexWrap="wrap">
        <Button key="log-all" hotkey="a" label={s.stage === null ? '[all]' : 'all'} onPress={pick(null)} />
        {s.run.stages.map(one => (
          <Button key={`log-${one.name}`} label={s.stage === one.name ? `[${one.name}]` : one.name} onPress={pick(one.name)} />
        ))}
      </Box>,
      <Box key="steps" gap="sm">
        <Button key="log-prev" hotkey="[" label="◀ stage" onPress={step(-1)} />
        <Button key="log-next" hotkey="]" label="stage ▶" onPress={step(1)} />
      </Box>,
      <Box key="lines" flexDirection="column" borderStyle="single" borderColor="inactive" paddingX={1}>
        {lines.length === 0 && <Text dimColor>Nothing logged in this stage.</Text>}
        {lines.map((line, i) => (
          <Box key={`l${i}`} gap="sm"><Text dimColor>{clock(line.at)}</Text><Text wrap="truncate-end">{line.text}</Text></Box>
        ))}
      </Box>,
    ], [['↑ ↓', 'move'], ['[ ]', 'prev / next stage'], ['a', 'all'], ['esc', 'back']])
}
