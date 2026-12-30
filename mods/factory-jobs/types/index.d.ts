/** One factory job: an issue run as a background agent. `waiting` is its last `WAITING:` line, null while it runs. */
export type Job = { issue: string; agentId: string; waiting: string | null }

declare module 'claude-code' {
  interface PluginState {
    'factory-jobs': { jobs: Shaped<Job[]> }
  }
}
