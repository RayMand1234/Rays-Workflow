# Ray's Workflow

A Claude Code software factory: one GitLab issue in, a gated draft MR out, with Ray approving at each wait.

- `skills/factory/` — the `/factory <issue>` skill (intake → split → design → brief → build → gate → draft MR → review → approve) and its Git Bash scripts.
- `mods/factory-jobs/` — `/factory-job <issue>` runs the skill as a background job; `/factory-jobs` pane, a band above the prompt, toasts when a job waits.
- `mods/factory-guard/` — blocks pushes/merges to dev and prod, migrations, and (for job agents) DB access and secret/config/CI files; `open_mr` tool opens a draft MR only after the gate passes.

## Install
Copy each folder into a project's `.claude/skills/<name>/`; Claude Code loads them there on its own.
Paths in `SKILL.md` and the mods are absolute to Ray's machine: change them to yours.
Metrics: `scripts/event.sh` appends to `~/factory-runs/events.jsonl`, and sends to Splunk HEC when `SPLUNK_HEC_URL` and `SPLUNK_HEC_TOKEN` are set.
