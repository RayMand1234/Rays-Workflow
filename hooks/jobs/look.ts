// The pane's shared look and the run it draws: status colors, stage icons, and a job joined with its team and log.
import type { AgentInfo } from 'claude-code'

import type { Job, LogLine, StageName } from '../../types'
import type { Status } from './jobs'

// shortcut: the element table is typed loosely; the engine validates each tree at render.
export type Ui = { Box: any; Text: any; Button: any }
export type Shown = Status | 'stopped'
export type StageNote = { by: string; agentId: string; tldr: string }
export type Run = Job & { title: string; summary: string; log: LogLine[]; notes: Partial<Record<StageName, StageNote>> }

export const STATUS = {
  running: { label: '● running', color: 'suggestion' },
  waiting: { label: '◐ waiting on you', color: 'warning' },
  done: { label: '✔ done', color: 'success' },
  failed: { label: '✘ failed', color: 'error' },
  stopped: { label: '■ stopped by you', color: 'inactive' },
} as const

export const ROW = {
  done: { icon: '✔', color: 'success' },
  current: { icon: '●', color: 'suggestion' },
  skipped: { icon: '–', color: 'inactive' },
  pending: { icon: '○', color: 'inactive' },
} as const

export const isLive = (status: Shown) => status === 'running' || status === 'waiting'

// The time window a stage ran in: from its report to the next one's (or now).
const windowOf = (job: Job, stage: StageName | null): [number, number] => {
  if (stage === null) return [-Infinity, Infinity]
  const at = job.stages.findIndex(one => one.name === stage)
  return [job.stages[at]?.at ?? Infinity, job.stages[at + 1]?.at ?? Infinity]
}

// A stage's log is the lines from its start to the next stage's start.
export const linesOf = (job: Job, log: LogLine[], stage: StageName | null) => {
  const [from, to] = windowOf(job, stage)
  return log.filter(line => line.at >= from && line.at < to)
}

export const agentName = (agent: AgentInfo) => agent.name ?? agent.description

// Who ran a stage: the first subagent the job started in its window, else the orchestrator itself.
const noteOf = (job: Job, team: AgentInfo[], stage: StageName): StageNote => {
  const [from, to] = windowOf(job, stage)
  const agent = team.find(one => one.startTime >= from && one.startTime < to)
  const tldr = job.notes[stage] ?? ''
  return agent ? { by: agentName(agent), agentId: agent.id, tldr } : { by: 'orchestrator', agentId: job.agentId, tldr }
}

/** A job ready to draw: its title, every stage's note, its log, and a summary (its TLDR, else what it does now). */
export const toRun = (job: Job, team: AgentInfo[], log: LogLine[], own: AgentInfo | undefined): Run => ({
  ...job,
  title: job.title ?? 'reading the issue…',
  summary: job.tldr ?? job.waiting ?? own?.label ?? log.at(-1)?.text ?? 'starting',
  log,
  notes: Object.fromEntries(job.stages.map(one => [one.name, noteOf(job, team, one.name)])),
})
