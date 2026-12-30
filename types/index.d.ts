/** The skill's numbered stages, in order. */
export type StageName = 'fetch' | 'intake' | 'worktree' | 'design' | 'spec' | 'build' | 'mr' | 'review' | 'approve'

/**
 * One factory job: an issue run as a background agent.
 * `waiting` is where its last turn stopped (its `WAITING:` line), null while it runs.
 * `stages` are the stages it reported, in order; `notes` the one-line TLDR each finished stage left.
 * `tldr` is set once it ends with a `TLDR:` line.
 */
export type Job = {
  issue: string
  title: string | null
  agentId: string
  waiting: string | null
  stages: { name: StageName; at: number }[]
  notes: Partial<Record<StageName, string>>
  tldr: string | null
  startedAt: number
  finishedAt: number | null
  tokens: number
  /** Build subagents started; every one after the first follows a red gate. */
  builds?: number
  /** Correction rounds: fixes after review, and builds again after a red gate. */
  rounds?: number
}

/** One line of a job's log: a tool call or a finished turn in the job's agent tree. */
export type LogLine = { at: number; text: string }

/** A run as the store keeps it past its session: the job and the end of its log. */
export type SavedRun = { job: Job; log: LogLine[] }

declare module 'claude-code' {
  interface PluginState {
    'factory': {
      jobs: Shaped<Job[]>
      /** Each job's log, by the job's agent id, newest last. */
      logs: Record<string, LogLine[]>
      /** The run the pane is focused on; null shows the list of runs. */
      focused: string | null
      /** The log the full-screen log pane shows: one job, one stage of it or all. */
      logView: { issue: string; stage: StageName | null } | null
      /** Stages whose log is open under them in the run view, as `<issue>:<stage>`. */
      stageLogs: string[]
      /** Runs of earlier sessions, newest first, read from the store when the session starts. */
      history: SavedRun[]
      /** Issues interrupted from the pane. */
      stopped: string[]
      /** Bumped every few seconds while a job runs, so the pane redraws its live parts. */
      tick: number
    }
  }
}
