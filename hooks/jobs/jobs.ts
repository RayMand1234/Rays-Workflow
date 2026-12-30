// Pure job logic: no `$`, so the tests call it directly.
import type { AgentInfo } from 'claude-code'

import type { Job, StageName } from '../../types'

export const STAGES: readonly StageName[] = ['fetch', 'intake', 'worktree', 'design', 'spec', 'build', 'mr', 'review', 'approve']
export const isStage = (name: string): name is StageName => (STAGES as readonly string[]).includes(name)

export type Status = 'running' | 'waiting' | 'done' | 'failed'
export type Row = { name: StageName; state: 'done' | 'current' | 'skipped' | 'pending'; ms: number | null }

export const newJob = (issue: string, agentId: string, now: number): Job =>
  ({ issue, title: null, agentId, waiting: null, stages: [], notes: {}, tldr: null, startedAt: now, finishedAt: null, tokens: 0 })

// What a job's turn ended on: its WAITING line, why it stopped, or null when it handed work to a subagent.
export const endLine = (answer: string, reason: string) =>
  answer.match(/^WAITING:\s*(.+)$/m)?.[1] ?? (reason === 'answer' ? null : `stopped (${reason})`)

const tldrOf = (answer: string) => answer.match(/^TLDR:\s*(.+)$/m)?.[1] ?? null

const patch = (agentId: string, change: (job: Job) => Job) => (list: Job[]) =>
  list.map(job => (job.agentId === agentId ? change(job) : job))

export const withWaiting = (agentId: string, waiting: string | null) => patch(agentId, job => ({ ...job, waiting }))
// A new stage starts; `done` is the TLDR of the stage it leaves.
export const withStage = (agentId: string, name: StageName, at: number, done?: string) => patch(agentId, job => {
  const left = job.stages.at(-1)?.name
  const notes = left && done ? { ...job.notes, [left]: done } : job.notes
  return { ...job, stages: [...job.stages, { name, at }], notes }
})
// A stage seen in the job's calls: kept only past the current one, so a rerun (a fix round) never steps back.
export const withSeen = (agentId: string, name: StageName, at: number) => patch(agentId, job => {
  const current = job.stages.at(-1)?.name
  return current && STAGES.indexOf(name) <= STAGES.indexOf(current) ? job : { ...job, stages: [...job.stages, { name, at }] }
})
// A stage's TLDR from its subagent's handback; one the orchestrator reported stays.
export const withNote = (agentId: string, name: StageName, note: string) =>
  patch(agentId, job => (job.notes[name] || !note ? job : { ...job, notes: { ...job.notes, [name]: note } }))
// Every fix, and every build after the first, is a correction round.
export const withSpawn = (agentId: string, kind: 'build' | 'fix') => patch(agentId, job => ({
  ...job,
  builds: (job.builds ?? 0) + (kind === 'build' ? 1 : 0),
  rounds: (job.rounds ?? 0) + (kind === 'fix' || (job.builds ?? 0) > 0 ? 1 : 0),
}))
/** A finished issue run that needed more than one correction round gets a retro. */
export const RETRO_AFTER = 2
export const needsRetro = (job: Job) => job.tldr !== null && /^\d+$/.test(job.issue) && (job.rounds ?? 0) >= RETRO_AFTER
export const withTitle = (agentId: string, title: string) => patch(agentId, job => ({ ...job, title }))
export const withTokens = (agentId: string, tokens: number) => patch(agentId, job => ({ ...job, tokens: job.tokens + tokens }))

// A turn that ends on `TLDR:` finishes the job; any other end waits on Ray.
export const withEnd = (agentId: string, answer: string, reason: string, at: number) => patch(agentId, job => {
  const tldr = tldrOf(answer)
  const last = job.stages.at(-1)?.name
  const notes = tldr && last && !job.notes[last] ? { ...job.notes, [last]: tldr } : job.notes
  return tldr ? { ...job, waiting: null, tldr, notes, finishedAt: at } : { ...job, waiting: endLine(answer, reason) }
})

// Jobs that hold a slot: not finished and their agent still alive.
const holdsSlot = (agents: AgentInfo[]) => (job: Job) =>
  ['running', 'waiting'].includes(statusOf(job, agents.find(agent => agent.id === job.agentId)))
export const countRunning = (list: Job[], agents: AgentInfo[]) => list.filter(holdsSlot(agents)).length

export const countWaiting = (list: Job[]) => list.filter(job => job.waiting !== null && job.tldr === null).length

export const statusOf = (job: Job, agent: AgentInfo | undefined): Status =>
  job.tldr !== null ? 'done'
    : agent?.status === 'failed' || agent?.status === 'killed' ? 'failed'
      : job.waiting !== null ? 'waiting' : 'running'

// The agent and its parents, nearest first; an agent the list lacks is its own chain.
const chain = (all: AgentInfo[], id: string): string[] => {
  const agent = all.find(one => one.id === id)
  return agent?.parentId ? [id, ...chain(all, agent.parentId)] : [id]
}

/** The job an agent works for: itself, or the job at the root of its spawn chain. */
export const jobFor = (list: Job[], all: AgentInfo[], agentId: string) =>
  chain(all, agentId).map(id => list.find(job => job.agentId === id)).find(job => job !== undefined)

/** Every agent a job's agent started, at any depth. */
export const descendants = (all: AgentInfo[], rootId: string): AgentInfo[] =>
  all.filter(agent => agent.parentId === rootId).flatMap(child => [child, ...descendants(all, child.id)])

export const isActive = (agent: AgentInfo) => agent.status === 'running' || agent.status === 'pending'

const reportedState = (job: Job, index: number): Row['state'] =>
  index === job.stages.length - 1 && job.tldr === null ? 'current' : 'done'

/** The stage graph: each stage done (with its time), current, skipped or still ahead. */
export const stageRows = (job: Job, now: number): Row[] => {
  const reached = STAGES.indexOf(job.stages.at(-1)?.name ?? 'fetch')
  return STAGES.map((name, i) => {
    const k = job.stages.findLastIndex(stage => stage.name === name)
    const start = job.stages[k]
    if (!start) return { name, state: i < reached || job.tldr !== null ? 'skipped' : 'pending', ms: null }
    const end = job.stages[k + 1]?.at ?? job.finishedAt ?? now
    return { name, state: reportedState(job, k), ms: end - start.at }
  })
}

export const stageNumber = (job: Job) => STAGES.indexOf(job.stages.at(-1)?.name ?? 'fetch') + (job.stages.length ? 1 : 0)

export const duration = (ms: number) => {
  const minutes = Math.floor(ms / 60_000)
  return minutes < 1 ? `${Math.floor(ms / 1000)}s` : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${minutes % 60}m`
}

export const tokenCount = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`)
