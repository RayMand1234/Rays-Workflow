// The project's factory config (~/.factory/projects/<repo>.json), read through the skill's cfg.sh.
import type { Hook } from 'claude-code'

/** Every field is optional: a project without a config gets the defaults. */
export type Config = {
  forge?: 'gitlab' | 'github'
  base?: string
  protected?: string[]
  apps?: string[]
  block?: {
    everyone?: { commands?: string[] }
    jobs?: { commands?: string[]; paths?: string[]; tools?: string[] }
  }
  limits?: { concurrency?: number }
  pick?: { label?: string; everyMinutes?: number }
}

type Engine = Parameters<Hook<'session.start'>>[0]

export const BASH = 'C:/Program Files/Git/bin/bash.exe' // shortcut: Git Bash on Windows (a bare `bash` can be WSL's); make it configurable for macOS/Linux

export const scriptPath = (root: string, script: string) => `${root}/skills/factory/scripts/${script}`

/** The config for the project at `cwd`; {} outside a git repo or on a bad file, so the defaults still guard. */
export async function readConfig($: Engine, cwd: string): Promise<Config> {
  const ran = await $.process.run([BASH, scriptPath($.plugin.root, 'cfg.sh'), '--json'], { cwd, timeoutMs: 15_000 })
  if (ran.exitCode !== 0) return {}
  try { return JSON.parse(ran.stdout) as Config } catch { return {} }
}
