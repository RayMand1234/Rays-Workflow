// Which stage a job has reached, read from the calls in its tree, so the graph moves without the model reporting it.
import type { StageName } from '../../types'

type Rule = [RegExp, StageName]
const BY_AGENT: Rule[] = [[/^intake/, 'intake'], [/^design/, 'design'], [/^spec/, 'spec'], [/^build/, 'build'], [/^(review|fix)/, 'review'], [/^approv/, 'approve']]
const BY_COMMAND: Rule[] = [[/\bworktree\.sh\b/, 'worktree'], [/\bmr\.sh\b/, 'mr'], [/\bfactory-review\b/, 'review']]

const first = (rules: Rule[], text: string) => rules.find(([pattern]) => pattern.test(text))?.[1] ?? null

/** The stage a subagent works on, by the name the skill gives it (`intake`, `builder`, `review-code`…). */
export const stageOfAgent = (name: string) => first(BY_AGENT, name.trim().toLowerCase())

/** The stage a call starts: the skill, a stage's subagent, the worktree or MR script, or the review label. */
export const stageOfCall = (tool: string, input: Record<string, unknown>): StageName | null =>
  tool === 'Skill' && String(input.skill).endsWith('factory:factory') ? 'fetch'
    : tool === 'Agent' ? stageOfAgent(String(input.name ?? input.description ?? ''))
      : tool === 'Bash' ? first(BY_COMMAND, String(input.command ?? ''))
        : /open_mr$/.test(tool) ? 'mr' : null

const spawnName = (input: Record<string, unknown>) => String(input.name ?? input.description ?? '').trim().toLowerCase()

/** A spawn that may start a correction round: a build (again, after a red gate) or a fix (after review). */
export const spawnKind = (tool: string, input: Record<string, unknown>): 'build' | 'fix' | null =>
  tool !== 'Agent' ? null : /^fix/.test(spawnName(input)) ? 'fix' : /^build/.test(spawnName(input)) ? 'build' : null

/** A subagent's handback, cut to its first line: the TLDR of its stage. */
export const noteOf = (answer: string) => (answer.split('\n').find(line => line.trim()) ?? '').trim().slice(0, 200)
