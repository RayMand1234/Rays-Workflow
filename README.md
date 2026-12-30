# Ray's Workflow

A Claude Code software factory for any repo: one issue (GitLab or GitHub) in, a gated draft MR out, with Ray approving at each wait.
One plugin, `factory`:

- `skills/factory/`: the `/factory <issue>` skill (intake → split → design → brief → build → gate → draft MR → review → approve) and its bash scripts.
- Jobs: `/factory-job <issue>` runs the skill as a background job. `/factory-jobs` opens a pane with a card per run (issue and title, stage strip, status, TLDR on hover). Opening a run shows its pipeline: each stage with who ran it, its TLDR, its log (opens under it) and its session; and the running stage shows its latest activity live; plus Talk to orchestrator and Interrupt. The graph follows the job's own calls (stage subagents, worktree and MR scripts), so it moves even when the model forgets to report a stage. A key bar sits at the bottom. Runs from earlier sessions (the latest per issue, up to 30) are listed under "Earlier sessions", with their stages, TLDRs and logs. A band above the prompt shows the runs, and a toast appears when a job waits on you.
- Guard: blocks pushes and merges to protected branches in every session. For job agents it also blocks secrets, dependency, CI and Docker files, plus whatever the project adds. Its `open_mr` tool opens a draft MR only after the gate passes.

## Install
```
/plugin install factory --marketplace RayMand1234/Rays-Workflow
```
Or, from a clone, load it in every session by adding the clone's path to `CLAUDE_CODE_PLUGIN_DIRS` under `env` in `~/.claude/settings.json`.
Needs bash (Git Bash on Windows, at `C:/Program Files/Git/bin/bash.exe`), node, and `glab` or `gh`.

## Per-project config
Nothing goes into the project's repo. Each project has `~/.factory/projects/<repo folder name>.json`.
When it is missing, the skill drafts one and asks you before writing it. Every key is optional:

```json
{
  "forge": "github",
  "base": "main",
  "protected": ["main"],
  "apps": ["api", "web"],
  "node": { "api": "20" },
  "gate": "npm --prefix {app} test && npm --prefix {app} run lint",
  "copy": ["api/.env"],
  "link": ["api/node_modules", "web/node_modules"],
  "block": {
    "everyone": { "commands": ["migration:run"] },
    "jobs": { "commands": ["\\bpsql\\b"], "paths": ["[\\\\/]migrations[\\\\/]"], "tools": ["^mcp__postgres"] }
  },
  "sensitive": "auth, permissions, migrations, CI, package.json, envs",
  "scope": "Touch only api/ and web/.",
  "notes": "Design system: web/DESIGN.md. Read CLAUDE.md first."
}
```

- `gate`: runs once per app the change touches, with `{app}` replaced, on that app's `node` major (nvm). It must exit 0 to pass.
- `copy` and `link`: untracked files copied into each job worktree, and folders linked into it. Worktrees live in `../<repo>-jobs/<issue>-<slug>`.
- `block`: regexes added to the guard's built-in rules.
- Defaults (`skills/factory/defaults.json`; a project overrides any key): `models` per stage, `reviewers` (code, spec, ux, ui,
  security, each with its model and when it runs), `limits` (`reviewRounds` 3, `splitLines` 300, `concurrency` 2),
  `pick` (`label` ready-for-agent, `everyMinutes` 0 = off).

Commands: `/factory-job <issue>` runs one issue; `/factory-pick` starts the issues labelled `pick.label`, up to the concurrency
limit; `/factory-gate` turns the reviewers' `checkable` findings into new gate checks, as a draft MR. Nothing merges itself.

Learning loop: the pane counts correction rounds (each `fix` subagent, and each `builder` after the first, i.e. after a red gate).
A run that hands over after two or more starts a retro job by itself (`factory-retro` skill; `/factory-retro <issue>` by hand).
It finds why the first attempt missed, appends one lesson per cause to `~/factory-runs/<repo>/lessons.jsonl`, waits on you,
and opens the picked checks and CLAUDE.md lines as a draft MR. Lessons about the factory itself or the config are only recorded for now.

Metrics: `scripts/event.sh` appends to `~/factory-runs/events.jsonl`. It also sends to Splunk HEC when `SPLUNK_HEC_URL` and `SPLUNK_HEC_TOKEN` are set.
