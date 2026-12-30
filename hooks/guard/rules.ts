// Pure rules: each answers why a command, path or tool is refused, or undefined.
// Built-in defaults hold for any project; the project's factory config adds its own (see README).

import type { Config } from '../config'

export type Rules = {
  everyoneCommand: (command: string) => string | undefined
  jobCommand: (command: string) => string | undefined
  jobPath: (path: string) => string | undefined
  jobTool: (tool: string) => string | undefined
}

type Rule = readonly [RegExp, string]

const firstReason = (rules: readonly Rule[]) => (text: string) =>
  rules.find(([pattern]) => pattern.test(text))?.[1]

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const fromConfig = (patterns: string[] | undefined, reason: string): Rule[] =>
  (patterns ?? []).map(pattern => [new RegExp(pattern), reason] as const)

const pushTo = (branches: string[]) =>
  new RegExp(`\\bgit\\s+push\\b[^|;&]*[\\s:+](origin\\/)?(${branches.map(escape).join('|')})(?=$|[\\s;&|"'])`)

const protectedBranches = (config: Config) =>
  config.protected ?? [...new Set([...(config.base ? [config.base] : []), 'main', 'master'])]

const JOB_PATHS: Rule[] = [
  [/(^|[\\/])(\.npmrc|\.env(\.[\w.-]+)?)$/, 'secrets and local config stay untouched'],
  [/(^|[\\/])(package(-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|\.gitlab-ci\.yml|Dockerfile[^\\/]*)$|[\\/]\.github[\\/]workflows[\\/]/, 'dependencies, CI and Docker need Ray'],
]

/** The rules for one project's config; an empty config gives the defaults. */
export const rulesFor = (config: Config): Rules => {
  const branches = protectedBranches(config)
  return {
    everyoneCommand: firstReason([
      [pushTo(branches), `${branches.join(', ')} only change through a merged MR`],
      [/\b(glab\s+mr|gh\s+pr)\s+merge\b/, 'Ray merges MRs himself'],
      ...fromConfig(config.block?.everyone?.commands, 'this project blocks it for every session'),
    ]),
    jobCommand: firstReason([
      [/\b(glab\s+mr|gh\s+pr)\s+create\b/, 'open the MR with the factory open_mr tool: it runs the gate first'],
      [/\bgit\s+stash\b/, 'no git stash in a job: commit or ask Ray'],
      ...fromConfig(config.block?.jobs?.commands, 'this project blocks it for factory jobs'),
    ]),
    jobPath: firstReason([...JOB_PATHS, ...fromConfig(config.block?.jobs?.paths, 'this project keeps factory jobs out of it')]),
    jobTool: firstReason(fromConfig(config.block?.jobs?.tools, 'this project keeps factory jobs off this tool')),
  }
}

// open_mr only works inside a factory worktree: ../<repo>-jobs/<issue>-<slug>.
export const isJobWorktree = (path: string) => /-jobs[\\/]\d+-[\w-]+[\\/]?$/.test(path)
