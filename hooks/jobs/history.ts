// Runs outlive their session: each issue's latest run and log is kept in the plugin's store (shared by sessions).
import type { Job, LogLine, SavedRun } from '../../types'

export const KEEP = 30
const PREFIX = 'run:'

export const keyOf = (issue: string) => PREFIX + issue
export const isRunKey = (key: string) => key.startsWith(PREFIX)
export const toSaved = (job: Job, log: LogLine[]): SavedRun => ({ job, log: log.slice(-200) })

// What another version stored may lack a field: a run without the basics is skipped.
export const isSaved = (value: unknown): value is SavedRun => {
  const job = (value as SavedRun | undefined)?.job
  return typeof job?.issue === 'string' && typeof job.agentId === 'string' && Array.isArray(job.stages) && Array.isArray((value as SavedRun).log)
}

const newestFirst = (saved: SavedRun[]) => [...saved].sort((a, b) => b.job.startedAt - a.job.startedAt)
export const kept = (saved: SavedRun[]) => newestFirst(saved).slice(0, KEEP).map(one => ({ ...one, job: { ...one.job, notes: one.job.notes ?? {}, title: one.job.title ?? null } }))
export const overflow = (saved: SavedRun[]) => newestFirst(saved).slice(KEEP).map(one => keyOf(one.job.issue))
