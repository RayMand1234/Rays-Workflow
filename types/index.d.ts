/** The skill's numbered stages, in order. */
export type StageName = 'fetch' | 'intake' | 'worktree' | 'design' | 'spec' | 'build' | 'mr' | 'review' | 'approve'

/**
 * One factory job: an issue run as a background agent.
 * `waiting` is where its last turn stopped (its `WAITING:` line), null while it runs.
 * `stages` are the stages it reported, in order; `tldr` is set once it ends with a `TLDR:` line.
 */
export type Job = {
  issue: string
  agentId: string
  waiting: string | null
  stages: { name: StageName; at: number }[]
  tldr: string | null
  startedAt: number
  finishedAt: number | null
  tokens: number
}

declare module 'claude-code' {
  interface PluginState {
    'factory': {
      jobs: Shaped<Job[]>
      /** Issues whose card shows its stage graph. */
      expanded: string[]
      /** Bumped every few seconds while a job runs, so the pane redraws its live parts. */
      tick: number
    }
  }
}
