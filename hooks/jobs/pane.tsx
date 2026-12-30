// The factory pane: a list of run cards; a focused run's pipeline with each stage's TLDR, log and session;
// and the full-screen log. Drawing only: the handlers it calls come from register.tsx.
import { atom, read, update } from 'claude-code'
import type { AgentInfo, Hook } from 'claude-code'

import type { Job, LogLine, SavedRun, StageName } from '../../types'
import { card } from './card'
import { screen } from './footer'
import { descendants, isActive, statusOf } from './jobs'
import { logScreen } from './logScreen'
import { agentName, toRun } from './look'
import type { Run, Shown, Ui } from './look'
import { runView } from './runView'

export type Engine = Parameters<Hook<'session.start'>>[0]

export const PANE = 'factory'
export const LOG_PANE = 'factory-log'
// Change the tag when Job's fields change (here and in register.tsx): it declines what an earlier version stored.
const jobs = atom({ plugin: 'factory', key: 'jobs' } as const, [] as Job[], { shape: 'jobs-3' })
const logs = atom({ plugin: 'factory', key: 'logs' } as const, {} as Record<string, LogLine[]>)
const focused = atom({ plugin: 'factory', key: 'focused' } as const, null as string | null)
const logView = atom({ plugin: 'factory', key: 'logView' } as const, null as { issue: string; stage: StageName | null } | null)
const stageLogs = atom({ plugin: 'factory', key: 'stageLogs' } as const, [] as string[])
const stopped = atom({ plugin: 'factory', key: 'stopped' } as const, [] as string[])
const tick = atom({ plugin: 'factory', key: 'tick' } as const, 0)
const history = atom({ plugin: 'factory', key: 'history' } as const, [] as SavedRun[])

/** What the pane needs from register.tsx: the actions behind its buttons. */
export type Actions = { interrupt: (job: Job) => Promise<void> }

type Seen = { runs: Run[]; earlier: number; agents: AgentInfo[]; halted: string[]; now: number }

const statusFor = (run: Run, seen: Seen): Shown =>
  seen.halted.includes(run.issue) ? 'stopped' : statusOf(run, seen.agents.find(one => one.id === run.agentId))

async function look($: Engine): Promise<Seen> {
  const [list, allLogs, agents, halted, now, saved] = await Promise.all([read($, jobs), read($, logs), $.agent.list(), read($, stopped), $.clock.now(), read($, history), read($, tick)])
  const runs = list.map(job => toRun(job, descendants(agents, job.agentId), allLogs[job.agentId] ?? [], agents.find(one => one.id === job.agentId)))
  // An earlier session's run its own session no longer drives: unfinished, it shows as stopped.
  const past = saved.filter(one => !list.some(job => job.issue === one.job.issue))
  const unfinished = past.filter(one => one.job.tldr === null).map(one => one.job.issue)
  return { runs: [...runs, ...past.map(one => toRun(one.job, [], one.log, undefined))], earlier: past.length, agents, halted: [...halted, ...unfinished], now }
}

function list(ui: Ui, $: Engine, seen: Seen) {
  const live = seen.runs.length - seen.earlier
  const waiting = seen.runs.filter(run => statusFor(run, seen) === 'waiting').length
  const working = seen.runs.reduce((n, run) => n + descendants(seen.agents, run.agentId).filter(isActive).length, 0)
  return screen(ui, [
    <ui.Text key="head" bold>Factory · {live} runs · {waiting} waiting on you · {working} agents working · {seen.earlier} earlier</ui.Text>,
    seen.runs.length === 0
      ? <ui.Text key="empty" dimColor>No jobs. Start one with /factory-job &lt;issue&gt; or /factory-pick.</ui.Text>
      : <ui.Text key="hint" dimColor>Hover a run for its TLDR, open it for its pipeline.</ui.Text>,
    ...seen.runs.flatMap((run, i) => [
      ...(i === live ? [<ui.Text key="earlier" dimColor>Earlier sessions</ui.Text>] : []),
      card(ui, {
      run, now: seen.now, status: statusFor(run, seen), hotkey: i < 9 ? `${i + 1}` : '',
      agents: descendants(seen.agents, run.agentId).filter(isActive).length + 1,
      onFocus: () => update($, focused, () => run.issue),
      }),
    ]),
  ], [['↑ ↓', 'move'], ['↵', 'open run'], ...(seen.runs.length ? [[`1-${Math.min(9, seen.runs.length)}`, 'jump to run'] as [string, string]] : []), ['esc', 'close']])
}

const flip = (id: string) => (open: string[]) => (open.includes(id) ? open.filter(one => one !== id) : [...open, id])

export async function openLog($: Engine, issue: string, stage: StageName | null) {
  await update($, logView, () => ({ issue, stage }))
  await $.ui.open({ id: LOG_PANE, title: `#${issue} log`, placement: 'full', closeOnEscape: true })
}

function focus(ui: Ui, $: Engine, run: Run, seen: Seen, opened: string[], actions: Actions) {
  return runView(ui, {
    run, now: seen.now, status: statusFor(run, seen),
    team: descendants(seen.agents, run.agentId).filter(isActive).map(agentName),
    onBack: () => update($, focused, () => null),
    onOrchestrator: () => $.ui.view({ agentId: run.agentId }),
    onInterrupt: () => actions.interrupt(run),
    openLogs: run.stages.map(one => one.name).filter(name => opened.includes(`${run.issue}:${name}`)),
    onLog: stage => openLog($, run.issue, stage),
    onStageLog: stage => update($, stageLogs, flip(`${run.issue}:${stage}`)),
    onSession: agentId => $.ui.view({ agentId }),
  })
}

export async function drawPane($: Engine, e: Parameters<Hook<'ui.render'>>[1], actions: Actions) {
  const ui = $.ui.resolve(e) as unknown as Ui
  const [seen, issue, opened] = await Promise.all([look($), read($, focused), read($, stageLogs)])
  const run = seen.runs.find(one => one.issue === issue)
  return run ? focus(ui, $, run, seen, opened, actions) : list(ui, $, seen)
}

export async function drawLog($: Engine, e: Parameters<Hook<'ui.render'>>[1]) {
  const ui = $.ui.resolve(e) as unknown as Ui
  const [seen, view] = await Promise.all([look($), read($, logView)])
  const run = seen.runs.find(one => one.issue === view?.issue)
  if (!view || !run) return <ui.Text dimColor>No log open.</ui.Text>
  return logScreen(ui, { run, stage: view.stage, onStage: stage => update($, logView, () => ({ issue: run.issue, stage })) })
}
