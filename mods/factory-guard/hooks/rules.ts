// Pure rules: each answers why a command or path is refused, or undefined.

type Rule = readonly [RegExp, string]

const firstReason = (rules: readonly Rule[]) => (text: string) =>
  rules.find(([pattern]) => pattern.test(text))?.[1]

// Every session in this repo (CLAUDE.md): changes reach dev/prod only through a merged MR.
export const everyoneCommand = firstReason([
  [/\bgit\s+push\b[^|;&]*[\s:+](origin\/)?(dev|prod)(?=$|[\s;&|"'])/, 'dev and prod only change through a merged MR'],
  [/\bglab\s+mr\s+merge\b/, 'Ray merges MRs himself'],
  [/\bmigration:(run|revert)\b|\bschema:(sync|drop)\b/, 'migrations run in deploy, never from an agent'],
])

// Factory jobs only.
export const jobCommand = firstReason([
  [/\bpsql\b|\bpg_dump\b/, 'factory jobs never touch a database'],
  [/\bglab\s+mr\s+create\b/, 'open the MR with the factory-guard open_mr tool: it runs the gate first'],
  [/\bgit\s+stash\b/, 'no git stash in a job: commit or ask Ray'],
])

export const jobPath = firstReason([
  [/(^|[\\/])\.npmrc$|[\\/]Frontend[\\/]config\.js$|[\\/]common[\\/]envs[\\/]/, 'secrets and local config stay untouched'],
  [/(^|[\\/])(package(-lock)?\.json|yarn\.lock|\.gitlab-ci\.yml|Dockerfile[^\\/]*)$/, 'dependencies, CI and Docker need Ray'],
  [/[\\/]migrations?[\\/]/, 'migrations need Ray'],
])

export const jobTool = firstReason([[/^mcp__postgre/, 'factory jobs never touch a database']])

// open_mr only works inside a factory worktree.
export const isJobWorktree = (path: string) => /[\\/]Dafeedback-jobs[\\/]\d+-[\w-]+[\\/]?$/.test(path)
