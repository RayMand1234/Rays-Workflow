import type { Hook, Register } from 'claude-code'

import { BASH, readConfig, scriptPath } from '../config'
import { isJobWorktree, rulesFor } from './rules'
import type { Rules } from './rules'

type Engine = Parameters<Hook<'tool.call'>>[0]

const OPEN_MR = 'mcp__factory__open_mr'
// The engine allows one $.process.run ten minutes at most.
const MAX_RUN = 10 * 60_000

// The project's rules, read at session start (and on each reload); defaults until then.
let rules: Rules = rulesFor({})

// A loop belongs to a factory job when the agent at the root of its spawn chain was started by this plugin.
async function isJob($: Engine, agentId: string | undefined) {
  if (!agentId) return false
  const agents = await $.agent.list()
  const byId = new Map(agents.map(agent => [agent.id, agent]))
  let agent = byId.get(agentId)
  while (agent?.parentId && byId.has(agent.parentId)) agent = byId.get(agent.parentId)
  return agent?.spawnedBy === $.plugin.name
}

async function commandReason($: Engine, command: string, agentId: string | undefined) {
  return rules.everyoneCommand(command) ?? ((await isJob($, agentId)) ? rules.jobCommand(command) : undefined)
}

async function openMr($: Engine, input: { worktree: string; apps?: string; title: string; description: string }) {
  if (!isJobWorktree(input.worktree)) return { deny: `${input.worktree} is not a factory worktree` }
  const gate = await $.process.run([BASH, scriptPath($.plugin.root, 'gate.sh'), input.apps ?? ''], { cwd: input.worktree, timeoutMs: MAX_RUN })
  if (!gate.stdout.startsWith('PASS')) return { deny: `Gate failed, no MR opened. Fix and call again:\n${gate.stdout.slice(-4000)}` }
  const opened = await $.process.run([BASH, scriptPath($.plugin.root, 'mr.sh'), input.title, input.description], { cwd: input.worktree, timeoutMs: MAX_RUN })
  if (opened.exitCode !== 0) return { deny: `Gate passed, but push or MR failed:\n${opened.stderr.slice(-2000)}` }
  return { result: { url: opened.stdout.trim() }, content: [{ type: 'text' as const, text: `Gate PASS. Draft MR: ${opened.stdout.trim()}` }] }
}

const guardFailed = (name: string) => `${name}: its guard failed, so the call is refused.`

type StartEngine = Parameters<Hook<'session.start'>>[0]

export async function startGuard($: StartEngine) {
  rules = rulesFor(await readConfig($, await $.session.cwd()))
  await $.tool.register({
    name: 'open_mr',
    description: 'Factory jobs: run the project gate in a factory worktree and, only on PASS, push the branch and open a draft MR/PR into the base branch. Returns the URL, or the gate failure.',
    isDeferred: false,
    inputSchema: {
      type: 'object',
      required: ['worktree', 'title', 'description'],
      properties: {
        worktree: { type: 'string', description: 'Absolute path of the job worktree (…/<repo>-jobs/<issue>-<slug>)' },
        apps: { type: 'string', description: 'Space-separated apps the change touches, from the project config; omit for a single-app repo' },
        title: { type: 'string' },
        description: { type: 'string', description: 'MR body, ending with Closes #<issue>' },
      },
    },
  })
}

export const registerGuard: Register = on => {
  on('tool.run', { tool: OPEN_MR }, ($, e) => openMr($, e as unknown as Parameters<typeof openMr>[1]))
    .catch(($, e, next) => (next.called ? next(e) : { deny: `${$.plugin.name}: open_mr failed before the MR was opened (${next.error.kind}): ${next.error.message ?? 'no message'}` }))

  on('tool.call', { tool: ['Bash', 'PowerShell'] }, async ($, e, next) => {
    const reason = await commandReason($, String((e as { command?: unknown }).command ?? ''), e.agentId)
    return reason ? { deny: `${$.plugin.name}: ${reason}` } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: guardFailed($.plugin.name) }))

  on('tool.call', { tool: ['Edit', 'Write', 'NotebookEdit'] }, async ($, e, next) => {
    const path = String((e as { file_path?: unknown; notebook_path?: unknown }).file_path ?? (e as { notebook_path?: unknown }).notebook_path ?? '')
    const reason = (await isJob($, e.agentId)) ? rules.jobPath(path) : undefined
    return reason ? { deny: `${$.plugin.name}: ${reason} (${path})` } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: guardFailed($.plugin.name) }))

  on('tool.call', { tool: /^mcp__/ }, async ($, e, next) => {
    const reason = (await isJob($, e.agentId)) ? rules.jobTool(String(e.tool)) : undefined
    return reason ? { deny: `${$.plugin.name}: ${reason}` } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: guardFailed($.plugin.name) }))
}
