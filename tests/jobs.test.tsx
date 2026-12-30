import { expect, test } from 'claude-code/testing'

import { stageRows, withSeen } from '../hooks/jobs/jobs'
import { stageOfAgent, stageOfCall } from '../hooks/jobs/infer'

const PANE = {
  plugin: 'factory', component: 'Pane', requestId: 'factory',
  props: { title: 'Factory', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const job42 = { issue: '42', title: null, agentId: 'a1', waiting: null, stages: [], notes: {}, tldr: null, startedAt: 0, finishedAt: null, tokens: 0 }
const RAN = { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }

test('bad input and a spawn without an id are refused', async ($, on) => {
  on('command.register', () => ({ value: { command: 'x' } }))
  on('tool.register', () => ({ value: { dispose: async () => undefined } }))
  on('clock.every', () => ({ value: () => undefined }))
  on('agent.spawn', () => ({ model: 'sonnet' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/' }))
  on('process.run', () => ({ value: { ...RAN, stdout: '{}' } }))
  on('agent.list', () => ({ value: [] }))
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  on('command.run', () => ({ text: 'engine' }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run({ command: 'factory-job', args: 'abc' })).text).toBe('Usage: /factory-job <issue number>')
  expect((await $.command.run({ command: 'factory-job', args: '#42' })).text).toBe('Could not start #42: no agent id')
})

test('stages with title and TLDRs, a log, the run view, a WAITING line and a TLDR', async ($, on) => {
  const toasts: string[] = []
  const viewed: string[] = []
  let now = 0
  const store = new Map<string, { value: unknown; version: number }>([['jobs', { value: { shape: 'jobs-3', value: [job42] }, version: 1 }]])
  on('state.get', (_, e) => ({ value: store.get(e.key) ?? { value: undefined, version: 0 } }))
  on('state.set', (_, e) => { const version = (store.get(e.key)?.version ?? 0) + 1; store.set(e.key, { value: e.value, version }); return { value: { isSet: true, version } } })
  on('ui.toast', (_, e) => { toasts.push(String(e.text)); return { value: undefined } })
  on('ui.status', () => ({ value: undefined }))
  on('ui.view', (_, e) => { viewed.push(String(e.agentId)); return { value: undefined } })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('tool.call', () => ({ text: 'ran' }) as never)
  on('process.run', () => ({ value: RAN }))
  on('clock.now', () => ({ value: now }))
  on('agent.list', () => ({ value: [
    { id: 'a1', status: 'running', description: '#42 factory', type: 'general-purpose', spawnedBy: 'factory', startTime: 0 },
    { id: 'b1', parentId: 'a1', status: 'running', name: 'builder', description: 'build', type: 'general-purpose', startTime: 200_000 },
  ] as never }))
  on('tool.run', () => ({ deny: 'engine' }))

  const stage = (input: object) => $.tool.run({ tool: 'mcp__factory__stage', agentId: 'a1', ...input } as never)
  now = 60_000; await stage({ stage: 'fetch', title: 'CSV export on reports' })
  now = 120_000; await stage({ stage: 'intake', done: 'issue read' })
  now = 180_000; await stage({ stage: 'build', done: 'accepted, low risk' })
  now = 240_000; await $.tool.call({ tool: 'Bash', command: 'bash gate.sh api', agentId: 'b1' } as never)
  expect((await $.tool.run({ tool: 'mcp__factory__stage', stage: 'build', agentId: 'zz' } as never)).deny).toBe('Only a factory job reports stages.')

  await $.turn.complete({ agentId: 'a1', answer: 'WAITING: approve the brief', reason: 'answer', durationMs: 1, isAborted: false, turnId: 't1' })
  expect(toasts).toEqual(['#42: approve the brief'])

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /CSV export on reports/ }))).toBeTruthy()
  expect((await ui.find({ type: 'Text', text: /approve the brief/ }))?.text).toBe('→ approve the brief')
  await ui.press({ key: 'run-42' })
  await ui.unmount()

  const run = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await run.find({ type: 'Text', text: 'accepted, low risk' }))?.text).toBe('accepted, low risk')
  await run.press({ key: 'orchestrator' })
  await run.press({ key: 'session-build' })
  expect(viewed).toEqual(['a1', 'b1'])
  await run.press({ key: 'log-build' })
  await run.unmount()
  const opened = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await opened.find({ type: 'Text', text: /builder: Bash bash gate.sh api/ }))).toBeTruthy()
  await opened.press({ key: 'back' })
  await opened.unmount()

  await $.turn.complete({ agentId: 'a1', answer: 'MR !300 opened.\nTLDR: added the filter, draft MR !300', reason: 'answer', durationMs: 1, isAborted: false, turnId: 't2' })
  expect(toasts.at(-1)).toBe('#42: done: added the filter, draft MR !300')
})

test('the graph marks stages done, skipped, current and ahead', () => {
  const job = { ...job42, stages: [{ name: 'fetch' as const, at: 0 }, { name: 'intake' as const, at: 60_000 }, { name: 'build' as const, at: 180_000 }] }
  const rows = stageRows(job, 240_000)
  expect(rows.map(row => `${row.name}:${row.state}:${row.ms}`)).toEqual([
    'fetch:done:60000', 'intake:done:120000', 'worktree:skipped:null', 'design:skipped:null', 'spec:skipped:null',
    'build:current:60000', 'mr:pending:null', 'review:pending:null', 'approve:pending:null',
  ])
})

test('pick starts labelled issues up to the concurrency limit, skipping known ones', async ($, on) => {
  const spawned: string[] = []
  const store = new Map<string, { value: unknown; version: number }>([['jobs', { value: { shape: 'jobs-3', value: [job42] }, version: 1 }]])
  on('state.get', (_, e) => ({ value: store.get(e.key) ?? { value: undefined, version: 0 } }))
  on('state.set', (_, e) => { const version = (store.get(e.key)?.version ?? 0) + 1; store.set(e.key, { value: e.value, version }); return { value: { isSet: true, version } } })
  on('session.cwd', () => ({ value: '/' }))
  on('process.run', (_, e) => ({ value: { ...RAN, stdout: String(e.argv.at(-1)).endsWith('pick.sh') ? '42\n50\n51\n52\n' : '{"limits":{"concurrency":3}}' } }))
  on('agent.list', () => ({ value: [{ id: 'a1', status: 'running', description: '#42 factory', type: 'general-purpose' }] as never }))
  on('agent.spawn', (_, e) => { spawned.push(String(e.name)); return { agentId: `id-${spawned.length}`, model: 'sonnet' } })
  on('clock.now', () => ({ value: 0 }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('command.run', () => ({ text: 'engine' }))
  const text = (await $.command.run({ command: 'factory-pick', args: '' })).text
  expect(spawned).toEqual(['job-50', 'job-51'])
  expect(text).toContain('3 new issues to pick, starting 2.')
})

test('runs of earlier sessions load from the store and show under their own heading', async ($, on) => {
  const state = new Map<string, { value: unknown; version: number }>()
  const kept = new Map<string, unknown>([
    ['run:7', { job: { ...job42, issue: '7', agentId: 'old', title: 'Old export', tldr: 'shipped !12', startedAt: 5 }, log: [{ at: 5, text: 'builder: Bash ls' }] }],
    ['run:8', { job: { ...job42, issue: '8', agentId: 'old2', title: 'Half done', startedAt: 6 }, log: [] }],
    ['run:9', { broken: true }],
  ])
  on('state.get', (_, e) => ({ value: state.get(e.key) ?? { value: undefined, version: 0 } }))
  on('state.set', (_, e) => { const version = (state.get(e.key)?.version ?? 0) + 1; state.set(e.key, { value: e.value, version }); return { value: { isSet: true, version } } })
  on('store.keys', () => ({ value: [...kept.keys()] }) as never)
  on('store.get', (_, e) => ({ value: kept.get((e as { key: string }).key) }) as never)
  on('store.delete', () => ({ value: { isDeleted: true, version: 0 } }) as never)
  on('session.cwd', () => ({ value: '/repo' }))
  on('process.run', () => ({ value: { ...RAN, stdout: '{}' } }))
  on('agent.list', () => ({ value: [] }))
  on('clock.now', () => ({ value: 10 }))
  on('clock.every', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('tool.register', () => ({ value: undefined }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }) as never)
  await $.session.start({ source: 'startup', cwd: '/repo' } as never)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: 'Earlier sessions' })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /Half done/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /Old export/ })).toBeTruthy()
  await ui.unmount()
})

test('the graph follows the calls in a job tree, without the stage tool', () => {
  expect(stageOfCall('Skill', { skill: 'factory:factory' })).toBe('fetch')
  expect(stageOfCall('Agent', { description: 'intake' })).toBe('intake')
  expect(stageOfCall('Bash', { command: 'bash /x/worktree.sh 151 slug' })).toBe('worktree')
  expect(stageOfCall('Agent', { name: 'builder' })).toBe('build')
  expect(stageOfAgent('review-code')).toBe('review')
  expect(stageOfCall('Bash', { command: 'ls' })).toBe(null)
  const seen = [['fetch', 1], ['intake', 2], ['worktree', 3], ['build', 4], ['intake', 5]] as const
  const [job] = seen.reduce((list, [name, at]) => withSeen('a1', name, at)(list), [job42])
  expect(job.stages.map(one => one.name)).toEqual(['fetch', 'intake', 'worktree', 'build'])
  expect(stageRows(job, 10).map(row => row.state).join(' ')).toBe('done done done skipped skipped current pending pending pending')
})

test('a run that needed two correction rounds starts its retro once it hands over', async ($, on) => {
  const spawned: { name: string; prompt: string }[] = []
  const store = new Map<string, { value: unknown; version: number }>([['jobs', { value: { shape: 'jobs-3', value: [job42] }, version: 1 }]])
  on('state.get', (_, e) => ({ value: store.get(e.key) ?? { value: undefined, version: 0 } }))
  on('state.set', (_, e) => { const version = (store.get(e.key)?.version ?? 0) + 1; store.set(e.key, { value: e.value, version }); return { value: { isSet: true, version } } })
  on('agent.list', () => ({ value: [{ id: 'a1', status: 'running', description: '#42 factory', type: 'general-purpose' }] as never }))
  on('agent.spawn', (_, e) => { spawned.push({ name: String(e.name), prompt: String(e.prompt) }); return { model: 'sonnet' } })
  on('tool.call', () => ({ result: {} }) as never)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('process.run', () => ({ value: { ...RAN, stdout: '{}' } }))
  on('session.cwd', () => ({ value: '/' }))
  on('clock.now', () => ({ value: 0 }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('store.set', () => ({ value: undefined }) as never)
  const spawn = (name: string) => $.tool.call({ tool: 'Agent', name, description: name, prompt: 'x', agentId: 'a1' } as never)
  const end = (turnId: string) => $.turn.complete({ agentId: 'a1', answer: 'TLDR: done, !9', reason: 'answer', durationMs: 1, isAborted: false, turnId })

  await spawn('builder'); await spawn('review-code'); await spawn('fix')
  await end('t1')
  expect(spawned).toEqual([])

  await spawn('builder')
  await end('t2')
  expect(spawned.map(one => one.name)).toEqual(['job-retro-42'])
  expect(spawned[0]?.prompt).toContain('factory:factory-retro')
  const jobs = (store.get('jobs')?.value as { value: { issue: string; rounds?: number }[] }).value
  expect(jobs.find(one => one.issue === '42')?.rounds).toBe(2)
})
