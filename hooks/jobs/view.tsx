// The pane's job cards (layout B): a stage bar per job, its stage graph when expanded, its TLDR when done.
import type { AgentInfo } from 'claude-code'

import type { Job } from '../../types'
import { duration, isActive, stageNumber, stageRows, STAGES, tokenCount } from './jobs'
import type { Row, Status } from './jobs'

// shortcut: the element table is typed loosely; the engine validates each tree at render.
export type Ui = { Box: any; Text: any; Button: any; Progress: any }

export type CardProps = {
  job: Job
  status: Status
  team: AgentInfo[]
  now: number
  isOpen: boolean
  onToggle: () => void
  onEnter: () => void
}

const STATUS = {
  running: { label: '● running', color: 'suggestion' },
  waiting: { label: '◐ waiting on you', color: 'warning' },
  done: { label: '✔ done', color: 'success' },
  failed: { label: '✘ failed', color: 'error' },
} as const

const ROW = {
  done: { icon: '✔', color: 'success' },
  current: { icon: '●', color: 'suggestion' },
  skipped: { icon: '–', color: 'inactive' },
  pending: { icon: '○', color: 'inactive' },
} as const

const facts = (p: CardProps) => {
  const elapsed = duration((p.job.finishedAt ?? p.now) - p.job.startedAt)
  const active = p.team.filter(isActive).length + (p.status === 'running' ? 1 : 0)
  return `${active} agents working · ${elapsed} · ${tokenCount(p.job.tokens)} tok`
}

function stageRow({ Box, Text }: Ui, row: Row, team: AgentInfo[]) {
  const { icon, color } = ROW[row.state]
  return (
    <Box key={row.name} flexDirection="column">
      <Box gap="sm">
        <Text color={color}>{icon}</Text>
        <Box width={10}><Text bold={row.state === 'current'} dimColor={row.state === 'skipped' || row.state === 'pending'}>{row.name}</Text></Box>
        {row.ms !== null && <Text dimColor>{duration(row.ms)}</Text>}
      </Box>
      {row.state === 'current' && team.map(agent => (
        <Box key={agent.id} paddingLeft={4} gap="sm">
          <Text dimColor>└</Text>
          <Text>{agent.name ?? agent.description}</Text>
          <Text color={agent.status === 'running' ? 'suggestion' : agent.status === 'failed' ? 'error' : 'inactive'}>{agent.status}</Text>
        </Box>
      ))}
    </Box>
  )
}

function graph(ui: Ui, p: CardProps) {
  const { Box } = ui
  return (
    <Box flexDirection="column" paddingLeft={2}>
      {stageRows(p.job, p.now).map(row => stageRow(ui, row, p.team))}
    </Box>
  )
}

export function card(ui: Ui, p: CardProps) {
  const { Box, Text, Button, Progress } = ui
  const { label, color } = STATUS[p.status]
  const n = stageNumber(p.job)
  const stage = p.job.stages.at(-1)?.name ?? 'starting'
  return (
    <Box key={p.job.agentId} flexDirection="column" borderStyle="round" borderColor={color} paddingX={1}>
      <Box justifyContent="space-between">
        <Text bold>#{p.job.issue}</Text>
        <Box gap="sm">
          <Button key={`graph-${p.job.issue}`} label={p.isOpen ? '▾ Graph' : '▸ Graph'} onPress={p.onToggle} />
          <Button key={`enter-${p.job.issue}`} label="Enter session" onPress={p.onEnter} />
        </Box>
      </Box>
      <Progress label="stage" value={p.status === 'done' ? STAGES.length : n} max={STAGES.length} valueText={`${stage} (${n}/${STAGES.length})`} color={color} />
      <Box gap="sm">
        <Text color={color}>{label}</Text>
        <Text dimColor>· {facts(p)}</Text>
      </Box>
      {p.status === 'waiting' && <Text color="warning">→ {p.job.waiting}</Text>}
      {p.job.tldr !== null && <Text>TLDR: {p.job.tldr}</Text>}
      {p.isOpen && graph(ui, p)}
    </Box>
  )
}
