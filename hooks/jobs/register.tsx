import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

import { BASH, readConfig, scriptPath } from '../config'
import type { Job, LogLine, SavedRun } from '../../types'
import { isRunKey, isSaved, keyOf, kept, overflow, toSaved } from './history'
import { countRunning, countWaiting, isStage, jobFor, needsRetro, newJob, STAGES, withEnd, withNote, withSeen, withSpawn, withStage, withTitle, withTokens, withWaiting } from './jobs'
import { noteOf, spawnKind, stageOfAgent, stageOfCall } from './infer'
import { toolLine, turnLine, withLine } from './log'
import { agentName } from './look'
import { drawPane, PANE } from './pane'

// Each file that reads state names its atoms itself (the engine lists them per file); pane.tsx holds the same ones.
const jobs = atom({ plugin: 'factory', key: 'jobs' } as const, [] as Job[], { shape: 'jobs-3' })
const logs = atom({ plugin: 'factory', key: 'logs' } as const, {} as Record<string, LogLine[]>)
const focused = atom({ plugin: 'factory', key: 'focused' } as const, null as string | null)
const stopped = atom({ plugin: 'factory', key: 'stopped' } as const, [] as string[])
const tick = atom({ plugin: 'factory', key: 'tick' } as const, 0)
const history = atom({ plugin: 'factory', key: 'history' } as const, [] as SavedRun[])

// A pattern: the generated MCP types list this plugin's own tool only while it is connected.
const STAGE_TOOL = /^mcp__factory__stage$/
type StageInput = { stage?: unknown; title?: unknown; done?: unknown }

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

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

async function reportStage($: Engine, agentId: string | undefined, input: StageInput) {
  const stage = String(input.stage)
  if (!isStage(stage)) return { deny: `Unknown stage "${stage}". Use one of: ${STAGES.join(', ')}.` }
  const job = agentId ? jobFor(await read($, jobs), await $.agent.list(), agentId) : undefined
  if (!job) return { deny: 'Only a factory job reports stages.' }
  await update($, jobs, withStage(job.agentId, stage, await $.clock.now(), text(input.done)))
  const title = text(input.title)
  if (title) await update($, jobs, withTitle(job.agentId, title))
  return { result: { issue: job.issue, stage }, content: [{ type: 'text' as const, text: `#${job.issue}: stage ${stage}` }] }
}

// Keeps the run in the store, so later sessions list it; the store failing never stops a job.
async function save($: Engine, agentId: string) {
  const job = (await read($, jobs)).find(one => one.agentId === agentId)
  if (job) await $.store.set(keyOf(job.issue), toSaved(job, (await read($, logs))[agentId] ?? [])).catch(() => undefined)
}

async function loadHistory($: Engine) {
  const keys = (await $.store.keys()).filter(isRunKey)
  const saved = (await Promise.all(keys.map(key => $.store.get(key)))).filter(isSaved)
  await Promise.all(overflow(saved).map(key => $.store.delete(key)))
  await update($, history, () => kept(saved))
}

async function freeSlots($: Engine) {
  const limit = (await readConfig($, await $.session.cwd())).limits?.concurrency ?? 2
  return limit - countRunning(await read($, jobs), await $.agent.list())
}

const GATE_PROMPT = 'Run the factory gate loop: call the Skill tool with skill "factory:factory-gate". ' +
  'You are a background job: Ray opens this conversation and talks to you here.'

const retroPrompt = (issue: string) =>
  `Run the factory retro for issue #${issue}: call the Skill tool with skill "factory:factory-retro" and args "${issue}". ` +
  'You are a background job: Ray opens this conversation and talks to you here.'

async function startJob($: Engine, issue: string, prompt = jobPrompt(issue), title?: string) {
  if ((await freeSlots($)) <= 0) return `Not starting #${issue}: the concurrency limit is reached. Finish or stop a job first.`
  const spawned = await $.agent.spawn({ prompt, description: `#${issue} factory`, name: `job-${issue}`, model: 'sonnet' })
  if (spawned.deny !== undefined || !spawned.agentId) return `Could not start #${issue}: ${spawned.deny ?? 'no agent id'}`
  const job = newJob(issue, spawned.agentId, await $.clock.now())
  await update($, jobs, list => [...list, job])
  await $.ui.open({ id: PANE, title: 'Factory' })
  if (title) await update($, jobs, withTitle(spawned.agentId, title))
  else if (/^\d+$/.test(issue)) await fetchTitle($, issue, spawned.agentId)
  return `Started #${issue} as a background job.`
}

// The card's title, from the forge; a failure leaves it to the skill's own report.
async function fetchTitle($: Engine, issue: string, agentId: string) {
  const ran = await $.process.run([BASH, scriptPath($.plugin.root, 'title.sh'), issue], { cwd: await $.session.cwd(), timeoutMs: 30_000 }).catch(() => undefined)
  const title = ran?.exitCode === 0 ? ran.stdout.trim() : ''
  if (title) await update($, jobs, withTitle(agentId, title))
}

// A call in a job's tree: a line in its log, and the stage it shows the job has reached.
async function track($: Engine, agentId: string | undefined, tool: string, input: Record<string, unknown>) {
  const found = agentId ? await logFor($, agentId) : undefined
  if (!found) return
  const at = await $.clock.now()
  await update($, logs, withLine(found.job.agentId, toolLine(at, found.who, tool, input)))
  const stage = stageOfCall(tool, input)
  if (stage) await update($, jobs, withSeen(found.job.agentId, stage, at))
  const kind = spawnKind(tool, input)
  if (kind) await update($, jobs, withSpawn(found.job.agentId, kind))
}

// One retro per issue: a run that needed more than one correction round, or Ray's /factory-retro.
async function startRetro($: Engine, issue: string) {
  const id = `retro-${issue}`
  if ((await read($, jobs)).some(job => job.issue === id)) return `#${issue} already has a retro: open it from /factory-jobs.`
  return startJob($, id, retroPrompt(issue), `Retro of #${issue}`)
}

// A job's own turn ended: record where it stopped, or its TLDR when it finished.
async function endTurn($: Engine, job: Job, e: Parameters<Hook<'turn.complete'>>[1]) {
  await update($, jobs, withEnd(job.agentId, e.answer, e.reason, await $.clock.now()))
  await save($, job.agentId)
  const ended = (await read($, jobs)).find(one => one.agentId === job.agentId)
  const line = ended?.tldr ? `done: ${ended.tldr}` : ended?.waiting
  await recordTurn($, job.issue, line ?? 'handed off', e.durationMs, e.usage)
  if (line) $.ui.toast(`#${job.issue}: ${line}`)
  if (ended && needsRetro(ended)) $.ui.toast(`#${job.issue} took ${ended.rounds} correction rounds. ${await startRetro($, job.issue)}`)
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

// Stops a job's agent (its subagents stop with it); Ray can still open its session and steer it on.
async function interrupt($: Engine, job: Job) {
  const ran = await $.agent.call({ tool: 'TaskStop', input: { task_id: job.agentId } })
  if (ran.deny !== undefined) return $.ui.toast(`Could not stop #${job.issue}: ${ran.deny}`)
  await update($, stopped, list => [...list, job.issue])
  await save($, job.agentId)
  $.ui.toast(`#${job.issue} stopped. Open its session to steer it on.`)
}

// Who in a job's tree did something: the orchestrator, or the subagent by name.
async function logFor($: Engine, agentId: string) {
  const list = await read($, jobs)
  if (list.length === 0) return undefined
  const agents = await $.agent.list()
  const job = jobFor(list, agents, agentId)
  const agent = agents.find(one => one.id === agentId)
  return job && { job, who: agentId === job.agentId || !agent ? 'orchestrator' : agentName(agent) }
}

async function logLine($: Engine, agentId: string | undefined, line: (at: number, who: string) => { at: number; text: string }) {
  const found = agentId ? await logFor($, agentId) : undefined
  if (found) await update($, logs, withLine(found.job.agentId, line(await $.clock.now(), found.who)))
}

// A stage's subagent finished: its first line is the stage's TLDR.
async function noteStage($: Engine, job: Job, agentId: string, answer: string) {
  const agent = (await $.agent.list()).find(one => one.id === agentId)
  const stage = agent && stageOfAgent(agentName(agent))
  if (stage) await update($, jobs, withNote(job.agentId, stage, noteOf(answer)))
}

const actions = ($: Engine) => ({ interrupt: (job: Job) => interrupt($, job) })

type StartEngine = Parameters<Hook<'session.start'>>[0]

export async function startJobs($: StartEngine) {
  await $.command.register({ name: 'factory-job', description: 'Run an issue through the factory as a background job', argumentHint: '<issue>' })
  await $.command.register({ name: 'factory-jobs', description: 'Show the factory jobs pane' })
  await $.command.register({ name: 'factory-gate', description: 'Turn checkable review findings into new gate checks, as a draft MR' })
  await $.command.register({ name: 'factory-retro', description: 'Learn from a factory run: why it needed corrections, as checks and CLAUDE.md lines', argumentHint: '<issue>' })
  await $.command.register({ name: 'factory-pick', description: 'Start jobs for the issues labelled for the factory, up to the concurrency limit' })
  const every = (await readConfig($, await $.session.cwd())).pick?.everyMinutes ?? 0
  if (every > 0) $.clock.every(every * 60_000, () => pick($).then(() => undefined))
  await $.tool.register({
    name: 'stage',
    description: 'Factory jobs: report the stage you are starting, so Ray sees it on the factory pane.',
    isDeferred: false,
    inputSchema: {
      type: 'object',
      required: ['stage'],
      properties: {
        stage: { type: 'string', enum: [...STAGES] },
        title: { type: 'string', description: 'With fetch: the issue title in a few words, for the run card.' },
        done: { type: 'string', description: 'One line: what the stage you are leaving produced (its TLDR).' },
      },
    },
  })
  $.clock.every(5000, () => tickIfRunning($))
  await loadHistory($).catch(() => undefined)
}

export const registerJobs: Register = on => {

  on('tool.run', { tool: STAGE_TOOL }, ($, e) => reportStage($, e.agentId, e as unknown as StageInput))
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

  on('command.run', { command: 'factory-retro' }, async ($, e) => {
    const issue = e.args.trim().replace(/^#/, '')
    return { text: /^\d+$/.test(issue) ? await startRetro($, issue) : 'Usage: /factory-retro <issue number>' }
  })

  on('command.run', { command: 'factory-pick' }, async $ => ({ text: await pick($) }))

  on('command.run', { command: 'factory-job' }, async ($, e) => {
    const issue = e.args.trim().replace(/^#/, '')
    if (!/^\d+$/.test(issue)) return { text: 'Usage: /factory-job <issue number>' }
    if ((await read($, jobs)).some(job => job.issue === issue)) return { text: `#${issue} already has a job: open it from /factory-jobs.` }
    return { text: await startJob($, issue) }
  })

  // Every tool call in a job's tree is a line in its log.
  on('tool.call', async ($, e, next) => {
    try { await track($, e.agentId, String(e.tool), e as unknown as Record<string, unknown>) } catch { /* the log never blocks a tool */ }
    return next(e)
  })

  // ← leaves a focused run for the list.
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'left' }, async ($, e, next) => {
    if (!(await read($, focused))) return next(e)
    await update($, focused, () => null)
    return {}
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
      await logLine($, e.agentId, (at, who) => turnLine(at, who, e.answer))
      if (job.agentId === e.agentId) await endTurn($, job, e)
      else if (e.agentId) await noteStage($, job, e.agentId, e.answer)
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

  on('ui.render', { component: 'Pane', requestId: PANE }, ($, e) => drawPane($, e, actions($)))
}
