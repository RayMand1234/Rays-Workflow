import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

import type { Job } from '../types'

const PANE = 'factory-jobs'
// Change the tag when Job's fields change: it declines what an earlier version stored.
const jobs = atom({ plugin: 'factory-jobs', key: 'jobs' } as const, [] as Job[], { shape: 'jobs-1' })

const jobPrompt = (issue: string) =>
  `Run the factory for GitLab issue #${issue}: call the Skill tool with skill "factory" and args "${issue}". ` +
  'You are a background job: Ray opens this conversation and talks to you here. ' +
  'If EnterWorktree is not available to you, run every command as `cd <worktree> && ...` with absolute paths.'

// What a job's turn ended on: its WAITING line, else why it stopped.
const endLine = (answer: string, reason: string) =>
  answer.match(/^WAITING:\s*(.+)$/m)?.[1] ?? (reason === 'answer' ? 'finished' : `stopped (${reason})`)

const withWaiting = (agentId: string, waiting: string | null) => (list: Job[]) =>
  list.map(job => (job.agentId === agentId ? { ...job, waiting } : job))

const countWaiting = (list: Job[]) => list.filter(job => job.waiting !== null).length

type Engine = Parameters<Hook<'turn.complete'>>[0]
type TurnCompleteUsage = Parameters<Hook<'turn.complete'>>[1]['usage']

async function showStatus($: Engine) {
  const n = countWaiting(await read($, jobs))
  $.ui.status(n ? `factory: ${n} waiting on you` : undefined)
}

const BASH = 'C:/Program Files/Git/bin/bash.exe' // Git Bash: a bare `bash` can be WSL's
const EVENT = 'C:/Users/RayMandelevi/Documents/Dafeedback/.claude/skills/factory/scripts/event.sh'

// One metrics event per job turn: how long it ran, what it cost, where it stopped.
async function recordTurn($: Engine, issue: string, line: string, durationMs: number, usage: TurnCompleteUsage) {
  const ts = new Date(await $.clock.now()).toISOString()
  const tokens = usage && { input: usage.input_tokens, output: usage.output_tokens, cacheRead: usage.cache_read_input_tokens, model: usage.model }
  await $.process.run([BASH, EVENT, JSON.stringify({ ts, kind: 'turn', issue, line, durationMs, tokens })])
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'factory-job', description: 'Run an issue through the factory as a background job', argumentHint: '<issue>' })
    await $.command.register({ name: 'factory-jobs', description: 'Show the factory jobs pane' })
    return next(e)
  })

  on('command.run', { command: 'factory-jobs' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Factory' })
    return { text: 'Factory pane opened.' }
  })

  on('command.run', { command: 'factory-job' }, async ($, e) => {
    const issue = e.args.trim().replace(/^#/, '')
    if (!/^\d+$/.test(issue)) return { text: 'Usage: /factory-job <issue number>' }
    if ((await read($, jobs)).some(job => job.issue === issue)) return { text: `#${issue} already has a job: open it from /factory-jobs.` }
    const spawned = await $.agent.spawn({ prompt: jobPrompt(issue), description: `#${issue} factory`, name: `job-${issue}`, model: 'sonnet' })
    if (spawned.deny !== undefined || !spawned.agentId) return { text: `Could not start #${issue}: ${spawned.deny ?? 'no agent id'}` }
    const agentId = spawned.agentId
    await update($, jobs, list => [...list, { issue, agentId, waiting: null }])
    await $.ui.open({ id: PANE, title: 'Factory' })
    return { text: `Started #${issue} as a background job.` }
  })

  // Ray answered a waiting job (or it woke): it runs again.
  on('turn.start', async ($, e, next) => {
    const { agentId } = e
    if (agentId && (await read($, jobs)).some(job => job.agentId === agentId)) {
      await update($, jobs, withWaiting(agentId, null))
      await showStatus($)
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const { agentId } = e
    const job = agentId ? (await read($, jobs)).find(one => one.agentId === agentId) : undefined
    if (job && agentId) {
      const line = endLine(e.answer, e.reason)
      await update($, jobs, withWaiting(agentId, line))
      await recordTurn($, job.issue, line, e.durationMs, e.usage)
      $.ui.toast(`#${job.issue}: ${line}`)
      await showStatus($)
    }
    return next(e)
  })

  // Always drawn, so a session shows the factory is loaded and what waits on Ray.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const list = await read($, jobs)
    const waiting = countWaiting(list)
    return (
      <Box gap="sm">
        <Text dimColor={waiting === 0} bold={waiting > 0}>
          {list.length === 0 ? 'Factory: no jobs · /factory-job <issue>' : `Factory: ${list.length} jobs · ${waiting} waiting on you`}
        </Text>
        <Button key="jobs" label="Jobs" onPress={() => $.ui.open({ id: PANE, title: 'Factory' })} />
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const list = await read($, jobs)
    return (
      <Box flexDirection="column" gap="sm">
        {list.length === 0 && <Text dimColor>No jobs. Start one with /factory-job &lt;issue&gt;.</Text>}
        {list.map(job => (
          <Box key={job.agentId} gap="sm">
            <Text bold>#{job.issue}</Text>
            <Text dimColor={job.waiting === null}>{job.waiting ?? 'running'}</Text>
            <Button key={`open-${job.agentId}`} label="Open" onPress={() => $.ui.view({ agentId: job.agentId })} />
          </Box>
        ))}
      </Box>
    )
  })
}
