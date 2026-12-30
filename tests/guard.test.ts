import { expect, test } from 'claude-code/testing'

import { isJobWorktree, rulesFor } from '../hooks/guard/rules'

const defaults = rulesFor({})
const project = rulesFor({
  base: 'dev',
  protected: ['dev', 'prod'],
  block: { everyone: { commands: ['migration:(run|revert)'] }, jobs: { commands: ['\\bpsql\\b'], paths: ['[\\\\/]migrations[\\\\/]'], tools: ['^mcp__postgre'] } },
})

test('pushes into protected branches are refused; a branch merely named after them is not', () => {
  for (const cmd of ['git push origin dev', 'git push origin HEAD:dev', 'git push -f origin prod', 'cd x && git push origin +dev', 'bash -c "git push origin dev"'])
    expect(project.everyoneCommand(cmd)).toBeDefined()
  for (const cmd of ['git push -u origin HEAD', 'git push origin 155-dev-roles', 'git fetch origin dev', 'git push origin devtools', 'git push origin main'])
    expect(project.everyoneCommand(cmd)).toBeUndefined()
  expect(defaults.everyoneCommand('git push origin main')).toBeDefined()
  expect(rulesFor({ base: 'develop' }).everyoneCommand('git push origin develop')).toBeDefined()
  expect(defaults.everyoneCommand('glab mr merge 12')).toBeDefined()
  expect(defaults.everyoneCommand('gh pr merge 12')).toBeDefined()
  expect(project.everyoneCommand('npm run migration:run')).toBeDefined()
  expect(defaults.everyoneCommand('npm run migration:run')).toBeUndefined()
})

test('job rules: built-in defaults plus the project config', () => {
  expect(defaults.jobCommand('glab mr create --draft')).toBeDefined()
  expect(defaults.jobCommand('gh pr create --draft')).toBeDefined()
  expect(defaults.jobCommand('glab mr view 3')).toBeUndefined()
  expect(defaults.jobCommand('psql -h db.internal')).toBeUndefined()
  expect(project.jobCommand('psql -h db.internal')).toBeDefined()
  expect(defaults.jobPath('C:/x/app-jobs/1-a/api/package.json')).toBeDefined()
  expect(defaults.jobPath('C:\\x\\api\\.env')).toBeDefined()
  expect(defaults.jobPath('C:/x/.github/workflows/ci.yml')).toBeDefined()
  expect(project.jobPath('C:/x/api/src/db/migrations/1-add.ts')).toBeDefined()
  expect(project.jobPath('C:/x/api/src/answers/answer.service.ts')).toBeUndefined()
  expect(project.jobTool('mcp__postgre-server__query')).toBeDefined()
  expect(defaults.jobTool('mcp__postgre-server__query')).toBeUndefined()
  expect(isJobWorktree('C:/Users/R/Documents/app-jobs/42-fix-x')).toBe(true)
  expect(isJobWorktree('C:/Users/R/Documents/app')).toBe(false)
})

test('the main loop may push a branch and edit anything; a job subagent two levels down may not', async ($, on) => {
  on('agent.list', () => ({ value: [
    { id: 'job', spawnedBy: 'factory', status: 'running', description: '', type: '' },
    { id: 'builder', parentId: 'job', status: 'running', description: '', type: '' },
    { id: 'other', status: 'running', description: '', type: '' },
  ] }))
  on('tool.call', () => ({ result: {} }))

  expect((await $.tool.call({ tool: 'Bash', command: 'gh pr create --draft' })).deny).toBeUndefined()
  expect((await $.tool.call({ tool: 'Bash', command: 'gh pr create --draft', agentId: 'other' })).deny).toBeUndefined()
  expect((await $.tool.call({ tool: 'Bash', command: 'gh pr create --draft', agentId: 'builder' })).deny).toMatch(/open_mr/)
  expect((await $.tool.call({ tool: 'Edit', file_path: 'C:/a/api/package.json', old_string: 'a', new_string: 'b', agentId: 'builder' })).deny).toMatch(/Ray/)
  expect((await $.tool.call({ tool: 'Bash', command: 'git push origin main' })).deny).toMatch(/merged MR/)
})

test('open_mr refuses a folder that is not a factory worktree, before running anything', async ($, on) => {
  let ran = 0
  on('process.run', () => { ran += 1; return { value: { exitCode: 0, stdout: 'PASS', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } })
  const answer = await $.tool.run({ tool: 'mcp__factory__open_mr', tool_use_id: 't', worktree: 'C:/Users/R/Documents/app', title: 'x', description: 'y' } as never)
  expect(answer.deny).toMatch(/not a factory worktree/)
  expect(ran).toBe(0)
})

test('open_mr runs the gate, then the MR script, each within the engine’s 10-minute limit', async ($, on) => {
  const calls: { script: string; timeoutMs?: number }[] = []
  let gate = 'PASS'
  let mr = { exitCode: 0, stdout: 'https://forge/x/-/merge_requests/9\n', stderr: '' }
  on('process.run', (_, e) => {
    const script = String(e.argv[1]).split(/[\\/]/).pop() ?? ''
    calls.push({ script, timeoutMs: e.init?.timeoutMs })
    const out = script === 'gate.sh' ? { exitCode: 0, stdout: gate, stderr: '' } : mr
    return { value: { ...out, isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const open = () => $.tool.run({ tool: 'mcp__factory__open_mr', tool_use_id: 't', worktree: 'C:/w/app-jobs/151-graph-text', apps: 'Frontend', title: 'fix: x', description: 'Closes #151' } as never)

  expect((await open()).result).toEqual({ url: 'https://forge/x/-/merge_requests/9' })
  expect(calls.map(one => one.script)).toEqual(['gate.sh', 'mr.sh'])
  expect(calls.every(one => (one.timeoutMs ?? 0) > 0 && (one.timeoutMs ?? 0) <= 600_000)).toBe(true)

  calls.length = 0; gate = 'FAIL lint'
  expect((await open()).deny).toMatch(/Gate failed[\s\S]*FAIL lint/)
  expect(calls.map(one => one.script)).toEqual(['gate.sh'])

  gate = 'PASS'; mr = { exitCode: 1, stdout: '', stderr: 'push rejected' }
  expect((await open()).deny).toMatch(/push or MR failed[\s\S]*push rejected/)
})
