import { expect, test } from 'claude-code/testing'

import { stageRows } from '../hooks/jobs/jobs'

const PANE = {
  plugin: 'factory', component: 'Pane', requestId: 'factory',
  props: { title: 'Factory', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const job42 = { issue: '42', agentId: 'a1', waiting: null, stages: [], tldr: null, startedAt: 0, finishedAt: null, tokens: 0 }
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

test('stages, a WAITING line, a TLDR, the graph and Enter session', async ($, on) => {
  const toasts: string[] = []
  const viewed: string[] = []
  let now = 0
  const store = new Map<string, { value: unknown; version: number }>([['jobs', { value: { shape: 'jobs-2', value: [job42] }, version: 1 }]])
  on('state.get', (_, e) => ({ value: store.get(e.key) ?? { value: undefined, version: 0 } }))
  on('state.set', (_, e) => { const version = (store.get(e.key)?.version ?? 0) + 1; store.set(e.key, { value: e.value, version }); return { value: { isSet: true, version } } })
  on('ui.toast', (_, e) => { toasts.push(String(e.text)); return { value: undefined } })
  on('ui.status', () => ({ value: undefined }))
  on('ui.view', (_, e) => { viewed.push(String(e.agentId)); return { value: undefined } })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('process.run', () => ({ value: RAN }))
  on('clock.now', () => ({ value: now }))
  on('agent.list', () => ({ value: [{ id: 'a1', status: 'running', description: '#42 factory', type: 'general-purpose', spawnedBy: 'factory' }, { id: 'b1', parentId: 'a1', status: 'running', name: 'builder', description: 'build', type: 'general-purpose' }] as never }))
  on('tool.run', () => ({ deny: 'engine' }))

  for (const stage of ['fetch', 'intake', 'build']) { now += 60_000; await $.tool.run({ tool: 'mcp__factory__stage', stage, agentId: 'b1' } as never) }
  expect((await $.tool.run({ tool: 'mcp__factory__stage', stage: 'build', agentId: 'zz' } as never)).deny).toBe('Only a factory job reports stages.')

  await $.turn.complete({ agentId: 'a1', answer: 'WAITING: approve the brief', reason: 'answer', durationMs: 1, isAborted: false, turnId: 't1' })
  expect(toasts).toEqual(['#42: approve the brief'])

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /approve the brief/ }))?.text).toBe('→ approve the brief')
  await ui.press({ key: 'graph-42' })
  await ui.unmount()
  const open = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await open.find({ type: 'Text', text: 'builder' }))?.text).toBe('builder')
  expect((await open.find({ type: 'Text', text: 'intake' }))?.text).toBe('intake')
  await open.press({ key: 'enter-42' })
  expect(viewed).toEqual(['a1'])
  await open.unmount()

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
  const store = new Map<string, { value: unknown; version: number }>([['jobs', { value: { shape: 'jobs-2', value: [job42] }, version: 1 }]])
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
