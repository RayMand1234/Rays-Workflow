// focused run: header with the orchestrator's session, then the pipeline as a timeline.
// Each stage that ran shows who ran it, its TLDR, its log and its agent's session.
import type { StageName } from '../../types'
import { duration, stageRows, tokenCount } from './jobs'
import type { Row } from './jobs'
import { strip } from './card'
import { screen } from './footer'
import { isLive, linesOf, ROW, STATUS } from './look'
import type { Run, Shown, Ui } from './look'

export type RunProps = {
  run: Run
  status: Shown
  now: number
  team: string[]
  openLogs: StageName[]
  onBack: () => void
  onOrchestrator: () => void
  onInterrupt: () => void
  onStageLog: (stage: StageName) => void
  onSession: (agentId: string) => void
}

const ran = (row: Row) => row.state === 'done' || row.state === 'current'

function header(ui: Ui, p: RunProps) {
  const { Box, Text, Button } = ui
  const { label, color } = STATUS[p.status]
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={color} paddingX={1}>
      <Box justifyContent="space-between">
        <Button key="back" hotkey="b" label="‹ All runs" onPress={p.onBack} />
        <Box gap="sm">
          <Button key="orchestrator" hotkey="o" variant="primary" label="Talk to orchestrator" onPress={p.onOrchestrator} />
          {isLive(p.status) && <Button key="stop" hotkey="x" label="■ Interrupt" onPress={p.onInterrupt} />}
        </Box>
      </Box>
      <Text><Text bold>#{p.run.issue}</Text> <Text bold color="claude">{p.run.title}</Text></Text>
      <Box gap="sm">{strip(ui, p.run, p.now)}<Text color={color}>{label}</Text>
        <Text dimColor>· {duration((p.run.finishedAt ?? p.now) - p.run.startedAt)} · {tokenCount(p.run.tokens)} tok</Text></Box>
      {p.status === 'waiting' && <Text color="warning">→ {p.run.waiting}</Text>}
      {p.status === 'done' && <Text wrap="wrap"><Text bold>TLDR:</Text> {p.run.summary}</Text>}
    </Box>
  )
}

const clock = (at: number) => new Date(at).toISOString().slice(11, 19)
const LIVE_LINES = 6

// The stage's log right under it on the rail: all of it when opened, else the running stage's latest lines.
function stageLog({ Box, Text }: Ui, p: RunProps, row: Row, rail: string, color: string, isTail: boolean) {
  const all = linesOf(p.run, p.run.log, row.name)
  const lines = isTail ? all.slice(-LIVE_LINES) : all
  return (
    <Box gap="sm">
      <Text color={color}>{rail}</Text>
      <Box flexDirection="column" borderStyle="single" borderColor="inactive" paddingX={1} flexGrow={1}>
        {isTail && <Text color={color} bold>● live{all.length > LIVE_LINES ? ` · last ${LIVE_LINES} of ${all.length}` : ''}</Text>}
        {lines.length === 0 && <Text dimColor>{isTail ? 'Starting…' : 'Nothing logged in this stage.'}</Text>}
        {lines.map((line, i) => (
          <Box key={`${row.name}-l${i}`} gap="sm"><Text dimColor>{clock(line.at)}</Text><Text wrap="truncate-end">{line.text}</Text></Box>
        ))}
      </Box>
    </Box>
  )
}

function stageBlock(ui: Ui, p: RunProps, row: Row, isLast: boolean) {
  const { Box, Text, Button } = ui
  const { icon, color } = ROW[row.state]
  const note = p.run.notes[row.name]
  const rail = isLast ? ' ' : '│'
  const isOpen = p.openLogs.includes(row.name)
  return (
    <Box key={row.name} flexDirection="column">
      <Box justifyContent="space-between">
        <Box gap="sm">
          <Text color={color}>{icon}</Text>
          <Box width={9}><Text bold={row.state === 'current'} dimColor={!ran(row)}>{row.name}</Text></Box>
          {row.ms !== null && <Text dimColor>{duration(row.ms)}</Text>}
          {note && <Text dimColor>· {row.state === 'current' && p.team.length ? p.team.join(', ') : note.by}</Text>}
        </Box>
        {ran(row) && (
          <Box gap="sm">
            <Button key={`log-${row.name}`} label={isOpen ? '▾ Logs' : '▸ Logs'} onPress={() => p.onStageLog(row.name)} />
            {note && <Button key={`session-${row.name}`} label="Enter session" onPress={() => p.onSession(note.agentId)} />}
          </Box>
        )}
      </Box>
      <Box gap="sm">
        <Text color={ran(row) ? color : 'inactive'}>{rail}</Text>
        {note?.tldr ? <Text wrap="wrap" dimColor={row.state === 'done'}>{note.tldr}</Text> : null}
      </Box>
      {isOpen ? stageLog(ui, p, row, rail, color, false) : row.state === 'current' && isLive(p.status) && stageLog(ui, p, row, rail, color, true)}
    </Box>
  )
}

export function runView(ui: Ui, p: RunProps) {
  const rows = stageRows(p.run, p.now)
  return screen(ui, [
    header(ui, p),
    <ui.Box key="pipeline" flexDirection="column" paddingX={1}>{rows.map((row, i) => stageBlock(ui, p, row, i === rows.length - 1))}</ui.Box>,
  ], [['↑ ↓', 'move'], ['↵', 'press'], ['← b', 'all runs'], ['o', 'orchestrator'],
    ...(isLive(p.status) ? [['x', 'interrupt'] as [string, string]] : []), ['esc', 'close']])
}
