import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'factory-jobs', component: 'Pane', requestId: 'factory-jobs',
  props: { title: 'Factory', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

test('bad input and a spawn without an id are refused', async ($, on) => {
  on('command.register', () => ({ value: { command: 'x' } }))
  on('agent.spawn', () => ({ model: 'sonnet' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.run', () => ({ text: 'engine' }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run({ command: 'factory-job', args: 'abc' })).text).toBe('Usage: /factory-job <issue number>')
  expect((await $.command.run({ command: 'factory-job', args: '#42' })).text).toBe('Could not start #42: no agent id')
})

test('a WAITING line toasts and shows in the pane; an answer clears it', async ($, on) => {
  const toasts: string[] = []
  let stored: { value: unknown; version: number } = { value: { shape: 'jobs-1', value: [{ issue: '42', agentId: 'a1', waiting: null }] }, version: 1 }
  on('state.get', () => ({ value: stored }))
  on('state.set', (_, e) => { stored = { value: e.value, version: stored.version + 1 }; return { value: { isSet: true, version: stored.version } } })
  on('ui.toast', (_, e) => { toasts.push(String(e.text)); return { value: undefined } })
  on('ui.status', () => ({ value: undefined }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  const events: string[] = []
  on('process.run', (_, e) => { events.push(String(e.argv.at(-1))); return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } })
  on('clock.now', () => ({ value: 0 }))

  await $.turn.complete({ agentId: 'a1', answer: 'Ready.\nWAITING: pick a design option', reason: 'answer', durationMs: 1, isAborted: false, turnId: 't1' })
  expect(toasts).toEqual(['#42: pick a design option'])
  expect(JSON.parse(events[0])).toMatchObject({ kind: 'turn', issue: '42', line: 'pick a design option', durationMs: 1 })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /design/ }))?.text).toBe('pick a design option')
  await ui.unmount()

  await $.turn.start({ agentId: 'a1', text: '2', turnId: 't2' })
  const after = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await after.find({ type: 'Text', text: /running/ }))?.text).toBe('running')
  await after.unmount()
})
