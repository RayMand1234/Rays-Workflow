// run card for the list: the whole card is one button that focuses the run; hover shows its TLDR.
import { duration, stageNumber, stageRows, STAGES, tokenCount } from './jobs'
import { ROW, STATUS } from './look'
import type { Run, Shown, Ui } from './look'

export type CardProps = { run: Run; status: Shown; agents: number; now: number; hotkey: string; onFocus: () => void }

// The pipeline at a glance: one colored mark per stage.
export function strip({ Text }: Ui, run: Run, now: number) {
  return <Text>{stageRows(run, now).map(row => <Text key={row.name} color={ROW[row.state].color}>{ROW[row.state].icon} </Text>)}</Text>
}

const facts = (p: CardProps) =>
  `${p.agents} agents · ${duration((p.run.finishedAt ?? p.now) - p.run.startedAt)} · ${tokenCount(p.run.tokens)} tok`

export function card(ui: Ui, p: CardProps) {
  const { Box, Text, Button } = ui
  const { label, color } = STATUS[p.status]
  const stage = p.run.stages.at(-1)?.name ?? 'starting'
  const scope = `run-${p.run.issue}`
  return (
    <Box key={p.run.agentId} flexDirection="column" borderStyle="round" borderColor={color} paddingX={1} hover={{ scope, borderStyle: 'bold' }}>
      <Button key={`run-${p.run.issue}`} plain hotkey={p.hotkey || undefined} onPress={p.onFocus}>
        <Box flexDirection="column">
          <Box justifyContent="space-between">
            <Text><Text bold>#{p.run.issue}</Text> <Text bold color="claude">{p.run.title}</Text></Text>
            <Text dimColor>{p.hotkey ? `${p.hotkey} ›` : '›'}</Text>
          </Box>
          <Box gap="sm">{strip(ui, p.run, p.now)}<Text dimColor>{stage} {stageNumber(p.run)}/{STAGES.length}</Text></Box>
          <Box gap="sm"><Text color={color}>{label}</Text><Text dimColor>· {facts(p)}</Text></Box>
          {p.status === 'waiting' && <Text color="warning">→ {p.run.waiting}</Text>}
        </Box>
      </Button>
      <Box display="none" hover={{ scope, display: 'flex' }} paddingLeft={1}>
        <Text wrap="wrap"><Text bold>{p.status === 'done' ? 'TLDR' : 'now'}:</Text> {p.run.summary}</Text>
      </Box>
    </Box>
  )
}
