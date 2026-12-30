// Pure log lines: what a tool call or a finished turn in a job's tree adds to its log.
import type { LogLine } from '../../types'

const MAX_LINES = 400
const MAX_TEXT = 160

const clip = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT)

// The one argument that says what a call does, by the tool's usual field.
const gist = (input: Record<string, unknown>) =>
  String(input.command ?? input.file_path ?? input.pattern ?? input.description ?? input.url ?? input.stage ?? input.skill ?? '')

export const toolLine = (at: number, who: string, tool: string, input: Record<string, unknown>): LogLine =>
  ({ at, text: clip(`${who}: ${tool} ${gist(input)}`) })

export const turnLine = (at: number, who: string, answer: string): LogLine =>
  ({ at, text: clip(`${who} finished: ${answer.split('\n').find(line => line.trim()) ?? ''}`) })

/** Adds a line to one job's log, keeping its newest MAX_LINES. */
export const withLine = (jobId: string, line: LogLine) => (logs: Record<string, LogLine[]>) =>
  ({ ...logs, [jobId]: [...(logs[jobId] ?? []), line].slice(-MAX_LINES) })
