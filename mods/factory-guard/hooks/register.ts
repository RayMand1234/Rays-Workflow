import type { Hook, Register } from 'claude-code'

import { everyoneCommand, isJobWorktree, jobCommand, jobPath, jobTool } from './rules'

type Engine = Parameters<Hook<'tool.call'>>[0]

const JOBS_PLUGIN = 'factory-jobs'
const OPEN_MR = 'mcp__factory-guard__open_mr'
const BASH = 'C:/Program Files/Git/bin/bash.exe' // Git Bash: a bare `bash` can be WSL's
const GATE = 'C:/Users/RayMandelevi/Documents/Dafeedback/.claude/skills/factory/scripts/gate.sh'
const PUSH_AND_OPEN = 'git push -q -u origin HEAD && glab mr create --draft --target-branch dev --title "$1" --description "$2" --yes'

// A loop belongs to a factory job when the agent at the root of its spawn chain was started by factory-jobs.
async function isJob($: Engine, agentId: string | undefined) {
  if (!agentId) return false
  const agents = await $.agent.list()
  const byId = new Map(agents.map(agent => [agent.id, agent]))
  let agent = byId.get(agentId)
  while (agent?.parentId && byId.has(agent.parentId)) agent = byId.get(agent.parentId)
  return agent?.spawnedBy === JOBS_PLUGIN
}

async function commandReason($: Engine, command: string, agentId: string | undefined) {
  return everyoneCommand(command) ?? ((await isJob($, agentId)) ? jobCommand(command) : undefined)
}

async function openMr($: Engine, input: { worktree: string; apps: string; title: string; description: string }) {
  if (!isJobWorktree(input.worktree)) return { deny: `${input.worktree} is not a factory worktree` }
  const gate = await $.process.run([BASH, GATE, input.apps], { cwd: input.worktree, timeoutMs: 45 * 60_000 })
  if (!gate.stdout.startsWith('PASS')) return { deny: `Gate failed, no MR opened. Fix and call again:\n${gate.stdout.slice(-4000)}` }
  const opened = await $.process.run([BASH, '-c', PUSH_AND_OPEN, '_', input.title, input.description], { cwd: input.worktree, timeoutMs: 5 * 60_000 })
  if (opened.exitCode !== 0) return { deny: `Gate passed, but push or MR failed:\n${opened.stderr.slice(-2000)}` }
  return { result: { url: opened.stdout.trim() }, content: [{ type: 'text' as const, text: `Gate PASS. Draft MR: ${opened.stdout.trim()}` }] }
}

const guardFailed = (name: string) => `${name}: its guard failed, so the call is refused.`

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'open_mr',
      description: 'Factory jobs: run the gate in a factory worktree and, only on PASS, push the branch and open a draft MR into dev. Returns the MR url, or the gate failure.',
      isDeferred: false,
      inputSchema: {
        type: 'object',
        required: ['worktree', 'apps', 'title', 'description'],
        properties: {
          worktree: { type: 'string', description: 'Absolute path of the job worktree (…/Dafeedback-jobs/<issue>-<slug>)' },
          apps: { type: 'string', description: '"Backend", "Frontend" or "Backend Frontend"' },
          title: { type: 'string' },
          description: { type: 'string', description: 'MR body, ending with Closes #<issue>' },
        },
      },
    })
    return next(e)
  })

  on('tool.run', { tool: OPEN_MR }, ($, e) => openMr($, e as unknown as Parameters<typeof openMr>[1]))
    .catch(($, e, next) => (next.called ? next(e) : { deny: `${$.plugin.name}: open_mr failed before the MR was opened.` }))

  on('tool.call', { tool: ['Bash', 'PowerShell'] }, async ($, e, next) => {
    const reason = await commandReason($, String((e as { command?: unknown }).command ?? ''), e.agentId)
    return reason ? { deny: `${$.plugin.name}: ${reason}` } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: guardFailed($.plugin.name) }))

  on('tool.call', { tool: ['Edit', 'Write', 'NotebookEdit'] }, async ($, e, next) => {
    const path = String((e as { file_path?: unknown; notebook_path?: unknown }).file_path ?? (e as { notebook_path?: unknown }).notebook_path ?? '')
    const reason = (await isJob($, e.agentId)) ? jobPath(path) : undefined
    return reason ? { deny: `${$.plugin.name}: ${reason} (${path})` } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: guardFailed($.plugin.name) }))

  on('tool.call', { tool: /^mcp__postgre/ }, async ($, e, next) => {
    const reason = (await isJob($, e.agentId)) ? jobTool(String(e.tool)) : undefined
    return reason ? { deny: `${$.plugin.name}: ${reason}` } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: guardFailed($.plugin.name) }))
}
