import { expect, test } from 'claude-code/testing'

import { everyoneCommand, isJobWorktree, jobCommand, jobPath } from '../hooks/rules'

test('pushes into dev or prod are refused; a branch merely named after them is not', () => {
  for (const cmd of ['git push origin dev', 'git push origin HEAD:dev', 'git push -f origin prod', 'cd x && git push origin +dev', 'bash -c "git push origin dev"'])
    expect(everyoneCommand(cmd)).toBeDefined()
  for (const cmd of ['git push -u origin HEAD', 'git push origin 155-dev-roles', 'git fetch origin dev', 'git push origin devtools'])
    expect(everyoneCommand(cmd)).toBeUndefined()
  expect(everyoneCommand('glab mr merge 12')).toBeDefined()
  expect(everyoneCommand('npm run migration:run')).toBeDefined()
})

test('job rules', () => {
  expect(jobCommand('psql -h db.internal')).toBeDefined()
  expect(jobCommand('glab mr create --draft')).toBeDefined()
  expect(jobCommand('glab mr view 3')).toBeUndefined()
  expect(jobPath('C:/x/Dafeedback-jobs/1-a/Backend/package.json')).toBeDefined()
  expect(jobPath('C:\\x\\Backend\\src\\common\\envs\\.env')).toBeDefined()
  expect(jobPath('C:/x/Frontend/config.js')).toBeDefined()
  expect(jobPath('C:/x/Backend/src/db/migrations/1-add.ts')).toBeDefined()
  expect(jobPath('C:/x/Backend/src/api/answers/answer.service.ts')).toBeUndefined()
  expect(isJobWorktree('C:/Users/R/Documents/Dafeedback-jobs/42-fix-x')).toBe(true)
  expect(isJobWorktree('C:/Users/R/Documents/Dafeedback')).toBe(false)
})

test('the main loop may run psql; a job subagent two levels down may not; nobody pushes to dev', async ($, on) => {
  on('agent.list', () => ({ value: [
    { id: 'job', spawnedBy: 'factory-jobs', status: 'running', description: '', type: '' },
    { id: 'builder', parentId: 'job', status: 'running', description: '', type: '' },
    { id: 'other', status: 'running', description: '', type: '' },
  ] }))
  on('tool.call', () => ({ result: {} }))

  expect((await $.tool.call({ tool: 'Bash', command: 'psql -c "select 1"' })).deny).toBeUndefined()
  expect((await $.tool.call({ tool: 'Bash', command: 'psql -c "select 1"', agentId: 'other' })).deny).toBeUndefined()
  expect((await $.tool.call({ tool: 'Bash', command: 'psql -c "select 1"', agentId: 'builder' })).deny).toMatch(/database/)
  expect((await $.tool.call({ tool: 'Edit', file_path: 'C:/a/Backend/package.json', old_string: 'a', new_string: 'b', agentId: 'builder' })).deny).toMatch(/Ray/)
  expect((await $.tool.call({ tool: 'Bash', command: 'git push origin dev' })).deny).toMatch(/merged MR/)
})

test('open_mr refuses a folder that is not a factory worktree, before running anything', async ($, on) => {
  let ran = 0
  on('process.run', () => { ran += 1; return { value: { exitCode: 0, stdout: 'PASS', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } })
  const answer = await $.tool.run({ tool: 'mcp__factory-guard__open_mr', tool_use_id: 't', worktree: 'C:/Users/R/Documents/Dafeedback', apps: 'Backend', title: 'x', description: 'y' } as never)
  expect(answer.deny).toMatch(/not a factory worktree/)
  expect(ran).toBe(0)
})
