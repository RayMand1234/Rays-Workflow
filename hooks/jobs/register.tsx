import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

import { BASH, readConfig, scriptPath } from '../config'
import type { Job } from '../../types'
import { countRunning, countWaiting, descendants, isActive, isStage, jobFor, newJob, statusOf, STAGES, withEnd, withStage, withTokens, withWaiting } from './jobs'
import { card } from './view'
import type { Ui } from './view'

const PANE = 'factory'
const STAGE_TOOL = 'mcp__factory__stage'
// Change the tag when Job's fields change: it declines what an earlier version stored.
const jobs = atom({ plugin: 'factory', key: 'jobs' } as const, [] as Job[], { shape: 'jobs-2' })
const expanded = atom({ plugin: 'factory', key: 'expanded' } as const, [] as string[])
const tick = atom({ plugin: 'factory', key: 'tick' } as const, 0)

const jobPrompt = (issue: string) =>
  `Run the factory for issue #${issue}: call the Skill tool with skill "factory:factory" and args "${issue}". ` +
  'You are a background job: Ray opens this conversation and talks to you here. ' +
  'If EnterWorktree is not available to you, run every command as `cd <worktree> && ...` with absolute paths.'

type Engine = Parameters<Hook<'turn.complete'>>[0]
type TurnCompleteUsage = Parameters<Hook<'turn.complete'>>[1]['usage']


async function showStatus($: Engine) {
  const n = countWaiting(await read($, jobs))
  $.ui.status(n ? `factory: ${n} waiting on you` : undefined)
}

// One metrics event per job turn: how long it ran, what it cost, where it stopped.
async function recordTurn($: Engine, issue: string, line: string, durationMs: number, usage: TurnCompleteUsage) {
  const ts = new Date(await $.clock.now()).toISOString()
  const tokens = usage && { input: usage.input_tokens, output: usage.output_tokens, cacheRead: usage.cache_read_input_tokens, model: usage.model }
  await $.process.run([BASH, scriptPath($.plugin.root, 'event.sh'), JSON.stringify({ ts, kind: 'turn', issue, line, durationMs, tokens })])
}

// Redraws the pane's clocks and agent lists while any job is still going.
async function tickIfRunning($: Engine) {
  if ((await read($, jobs)).some(job => job.tldr === null)) await update($, tick, n => n + 1)
}

async function reportStage($: Engine, agentId: string | undefined, stage: string) {
  if (!isStage(stage)) return { deny: `Unknown stage "${stage}". Use one of: ${STAGES.join(', ')}.` }
  const job = agentId ? jobFor(await read($, jobs), await $.agent.list(), agentId) : undefined
  if (!job) return { deny: 'Only a factory job reports stages.' }
  await update($, jobs, withStage(job.agentId, stage, await $.clock.now()))
  return { result: { issue: job.issue, stage }, content: [{ type: 'text' as const, text: `#${job.issue}: stage ${stage}` }] }
}

async function freeSlots($: Engine) {
  const limit = (await readConfig($, await $.session.cwd())).limits?.concurrency ?? 2
  return limit - countRunning(await read($, jobs), await $.agent.list())
}

const GATE_PROMPT = 'Run the factory gate loop: call the Skill tool with skill "factory:factory-gate". ' +
  'You are a background job: Ray opens this conversation and talks to you here.'

async function startJob($: Engine, issue: string, prompt = jobPrompt(issue)) {
  if ((await freeSlots($)) <= 0) return `Not starting #${issue}: the concurrency limit is reached. Finish or stop a job first.`
  const spawned = await $.agent.spawn({ prompt, description: `#${issue} factory`, name: `job-${issue}`, model: 'sonnet' })
  if (spawned.deny !== undefined || !spawned.agentId) return `Could not start #${issue}: ${spawned.deny ?? 'no agent id'}`
  const job = newJob(issue, spawned.agentId, await $.clock.now())
  await update($, jobs, list => [...list, job])
  await $.ui.open({ id: PANE, title: 'Factory' })
  return `Started #${issue} as a background job.`
}

// A job's own turn ended: record where it stopped, or its TLDR when it finished.
async function endTurn($: Engine, job: Job, e: Parameters<Hook<'turn.complete'>>[1]) {
  await update($, jobs, withEnd(job.agentId, e.answer, e.reason, await $.clock.now()))
  const ended = (await read($, jobs)).find(one => one.agentId === job.agentId)
  const line = ended?.tldr ? `done: ${ended.tldr}` : ended?.waiting ?? 'finished'
  await recordTurn($, job.issue, line, e.durationMs, e.usage)
  $.ui.toast(`#${job.issue}: ${line}`)
  await showStatus($)
}

// Starts a job for each open issue with the pick label, oldest first, while slots are free.
async function pick($: Engine) {
  const ran = await $.process.run([BASH, scriptPath($.plugin.root, 'pick.sh')], { cwd: await $.session.cwd(), timeoutMs: 60_000 })
  if (ran.exitCode !== 0) return `Could not list issues: ${ran.stderr.trim()}`
  const known = (await read($, jobs)).map(job => job.issue)
  const fresh = ran.stdout.split('\n').map(line => line.trim()).filter(issue => /^\d+$/.test(issue) && !known.includes(issue))
  const take = fresh.slice(0, Math.max(0, await freeSlots($)))
  const started = await Promise.all(take.map(issue => startJob($, issue)))
  return [`${fresh.length} new issues to pick, starting ${take.length}.`, ...started].join('\n')
}

async function toggle($: Engine, issue: string) {
  await update($, expanded, list => (list.includes(issue) ? list.filter(one => one !== issue) : [...list, issue]))
}

type StartEngine = Parameters<Hook<'session.start'>>[0]

export async function startJobs($: StartEngine) {
  await $.command.register({ name: 'factory-job', description: 'Run an issue through the factory as a background job', argumentHint: '<issue>' })
  await $.command.register({ name: 'factory-jobs', description: 'Show the factory jobs pane' })
  await $.command.register({ name: 'factory-gate', description: 'Turn checkable review findings into new gate checks, as a draft MR' })
  await $.command.register({ name: 'factory-pick', description: 'Start jobs for the issues labelled for the factory, up to the concurrency limit' })
  const every = (await readConfig($, await $.session.cwd())).pick?.everyMinutes ?? 0
  if (every > 0) $.clock.every(every * 60_000, () => pick($).then(() => undefined))
  await $.tool.register({
    name: 'stage',
    description: 'Factory jobs: report the stage you are starting, so Ray sees it on the factory pane.',
    isDeferred: false,
    inputSchema: { type: 'object', required: ['stage'], properties: { stage: { type: 'string', enum: [...STAGES] } } },
  })
  $.clock.every(5000, () => tickIfRunning($))
}

export const registerJobs: Register = on => {

  on('tool.run', { tool: STAGE_TOOL }, ($, e) => reportStage($, e.agentId, String((e as unknown as { stage: unknown }).stage)))
    .catch(($, e, next) => (next.called ? next(e) : { deny: `${$.plugin.name}: could not record the stage.` }))

  on('command.run', { command: 'factory-jobs' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Factory' })
    return { text: 'Factory pane opened.' }
  })

  on('command.run', { command: 'factory-gate' }, async $ => {
    if ((await read($, jobs)).some(job => job.issue === 'gate' && job.tldr === null)) return { text: 'The gate loop is already running: open it from /factory-jobs.' }
    await update($, jobs, list => list.filter(job => job.issue !== 'gate'))
    return { text: await startJob($, 'gate', GATE_PROMPT) }
  })

  on('command.run', { command: 'factory-pick' }, async $ => ({ text: await pick($) }))

  on('command.run', { command: 'factory-job' }, async ($, e) => {
    const issue = e.args.trim().replace(/^#/, '')
    if (!/^\d+$/.test(issue)) return { text: 'Usage: /factory-job <issue number>' }
    if ((await read($, jobs)).some(job => job.issue === issue)) return { text: `#${issue} already has a job: open it from /factory-jobs.` }
    return { text: await startJob($, issue) }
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

  // Every turn in a job's tree adds its tokens; the job's own turn also says where it stopped.
  on('turn.complete', async ($, e, next) => {
    const job = e.agentId ? jobFor(await read($, jobs), await $.agent.list(), e.agentId) : undefined
    if (job) {
      await update($, jobs, withTokens(job.agentId, (e.usage?.input_tokens ?? 0) + (e.usage?.output_tokens ?? 0)))
      if (job.agentId === e.agentId) await endTurn($, job, e)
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
    const ui = $.ui.resolve(e) as unknown as Ui
    const { Box, Text } = ui
    const [list, open, , agents, now] = await Promise.all([read($, jobs), read($, expanded), read($, tick), $.agent.list(), $.clock.now()])
    const rows = list.map(job => ({ job, team: descendants(agents, job.agentId) }))
    const activeAgents = rows.reduce((n, { job, team }) => n + team.filter(isActive).length + (job.tldr === null && job.waiting === null ? 1 : 0), 0)
    return (
      <Box flexDirection="column" gap="sm">
        <Text bold>Factory · {list.length} runs · {countWaiting(list)} waiting on you · {activeAgents} agents working</Text>
        {list.length === 0 && <Text dimColor>No jobs. Start one with /factory-job &lt;issue&gt;.</Text>}
        {rows.map(({ job, team }) => card(ui, {
          job,
          status: statusOf(job, agents.find(agent => agent.id === job.agentId)),
          team,
          now,
          isOpen: open.includes(job.issue),
          onToggle: () => toggle($, job.issue),
          onEnter: () => $.ui.view({ agentId: job.agentId }),
        }))}
      </Box>
    )
  })
}
