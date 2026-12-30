---
name: factory
description: Run the software factory on one issue (GitLab or GitHub), from intake to a gated draft MR handed to Ray, in any repo. Use when Ray types /factory <issue>, or asks to run the factory or build an issue end to end.
argument-hint: <issue number>
---

# Factory job: issue #$ARGUMENTS

You run one issue through the stages below, in order. You are the session Ray talks to about this job,
so when a stage needs him, stop and ask; never guess past a wait.

## Ground rules
- Shell: Git Bash on Windows, bash elsewhere. `F=<this skill's base directory>/scripts` (absolute, shown when the skill loaded;
  the plugin lives outside the repo, so worktrees don't have it). Run each script with `bash`.
- **Project config** — `bash $F/cfg.sh <key>` reads it; `bash $F/cfg.sh` prints its path (`~/.factory/projects/<repo>.json`,
  outside every repo). Keys: `forge` (`gitlab`|`github`), `base` (target branch), `protected`, `apps`, `node.<app>`,
  `gate` (command run per app, `{app}` replaced), `copy`, `link`, `block`, `sensitive`, `scope`, `notes`.
  `FORGE`, `BASE`, `NOTES`, `SCOPE`, `SENSITIVE` below mean those values. If the file is missing, read the repo (CLAUDE.md, README,
  package files, CI config, the remote URL) and draft one with every key, then wait on Ray to OK it before writing it there.
- **Forge CLI:** `glab` for gitlab, `gh` for github. Use the matching command wherever a step names an action (view issue, list MRs, create issue).
- `ART=~/factory-runs/<repo>/$ARGUMENTS` (`mkdir -p` it). Keep every artifact there, never in the repo.
- Keep the issue's labels current with `bash $F/stage.sh <issue> <label> [comment]` at each stage named below.
- **Waiting on Ray:** run `bash $F/stage.sh <issue> needs-approval "<one line>"`, then end your turn with
  a last line `WAITING: <what you need>`. Ray answers in this chat; carry on from that stage.
- **Stages:** when you start a numbered stage below, call `mcp__factory__stage` with its name
  (`fetch`, `intake`, `worktree`, `design`, `spec`, `build`, `mr`, `review`, `approve`). Skipped stages need no call. This drives Ray's pane.
- **Done:** whenever the job ends for good (handed over, split, rejected, or stopped by Ray), make your last line
  `TLDR: <one line: what changed or why it stopped, and the MR or issue links>`. Never on a wait.
- Show a file to Ray: `cmd //c start "" "$(cygpath -w <file>)"` on Windows, `open`/`xdg-open` elsewhere.
- Never: push to a protected branch, merge, run migrations, touch a database, commit secrets, env or local config files,
  delete or skip tests, edit dependency manifests, lockfiles, CI or Dockerfiles. The factory guard enforces most of this.
- Stay inside SCOPE; anything outside it escalates to Ray.
- Subagents: pass each one the paths it needs (`$ART`, the worktree) and NOTES; they don't see this chat.

## 1. Fetch
`stage.sh $ARGUMENTS factory-planning`. Read the issue with its comments, its linked issues, and the open MRs into BASE.

## 2. Intake (subagent, model opus)
It reads the issue, the repo's `CLAUDE.md`/README and what NOTES points at, edits nothing, and returns:
- decision: `accept`, `split`, `needs-info` or `reject`.
- **split** when the work does more than one job, or needs more than about 300 changed lines.
  It then returns the parts: a title, two lines of why, and the order (which part blocks which). Each part must be buildable alone.
- apps (from `cfg.sh apps`; none for a single-app repo), ui (changes what a user sees), db (migration/entity/schema),
  small (low risk, one app, no ui, no db, about one screen of diff), risk (`low`/`high`: auth, permissions, data loss → high),
  blocked_by (open issues/MRs this one needs merged first, not mere topic overlap), questions, a summary.

Write it to `$ART/intake.md`. Then:
- `needs-info`, `reject`, db, or out of SCOPE → wait on Ray with the questions or reason. His answer overrides the issue.
- `split` → wait on Ray with the parts. On his OK (and his edits): create each part as a short issue
  (`<2-4 lines>. Split from #$ARGUMENTS.`), link the order as "blocks" (gitlab: `glab api -X POST "projects/:id/issues/<blocker>/links"
  -f target_project_id=<id> -f target_issue_iid=<blocked> -f link_type=blocks`; github: a "Blocked by #N" line in each body),
  comment the list on #$ARGUMENTS, `stage.sh $ARGUMENTS none`, and stop. The job is done.
- blocked_by still open → wait on Ray: build on BASE, build on top of the blocker's branch, or stop.

## 3. Worktree
Pick a short kebab slug from the issue title. From the main repo, `dir=$(bash $F/worktree.sh $ARGUMENTS <slug>)`
(it lands in `../<repo>-jobs/`), then `EnterWorktree` with that path. Folders in config `link` are links into the main repo:
never `rm -rf` the worktree or `git worktree remove` it; only `bash $F/worktree-remove.sh <path>`, and only when Ray asks.
If Ray chose "build on top", `git merge origin/<blocker>-*` there first.

## 4. Design (ui only; subagent, model sonnet)
It reads the design system and UI guidance NOTES names, and the screen's components, and writes 3 genuinely different options
to `$ART/design/option-{1,2,3}.html`: the real screen in context, in the app's language and direction, realistic mock data,
the project's token values only, inline CSS, no external URLs.
It returns a label and one line of trade-off per option, and a recommendation.
Open the three files, then wait on Ray to pick one (or describe another).

## 5. Spec and brief (subagent, model opus; skip the spec for small issues)
It writes `$ART/spec.md` (goal, files to change, the test to add or update, out of scope) and `$ART/brief.html`
for Ray to scan in one minute: **Why** it's needed, **What** it fixes, **How** (files, test, risk, what's left out),
and, for ui, the picked option embedded in an `<iframe src="design/option-N.html">`. One self-contained page, inline CSS.
For small issues, write the brief yourself.
Open the brief, `stage.sh $ARGUMENTS needs-approval`, and wait on Ray. If he rejects it, wait for his note, redo
spec and brief with it, and ask again. Never start building without his OK on a brief.

## 6. Build (subagent, model sonnet)
`stage.sh $ARGUMENTS factory-building`. It works in the worktree, reads `$ART/spec.md`, the picked design, Ray's answers
and NOTES, follows the repo's `CLAUDE.md` files and conventions (small diff), adds or updates a test,
runs `bash $F/gate.sh "<apps>"` from the worktree root until it prints `PASS`, and commits with a message ending in
`Closes #$ARGUMENTS`. It does not push. If it can't reach PASS, stop: `stage.sh $ARGUMENTS ready-for-human` and wait on Ray.

## 7. Draft MR
Call the `mcp__factory__open_mr` tool with the worktree path, the apps, the issue title and a description ending
`Closes #$ARGUMENTS`. It reruns the gate, and only on PASS pushes and opens the draft MR into BASE; raw `glab mr create`/`gh pr create`
are blocked. On a gate failure, go back to stage 6. Then `stage.sh $ARGUMENTS factory-review`. Review fixes are pushed with `git push`.

## 8. Review (max 3 rounds)
A fresh reviewer subagent (model sonnet) reads `git diff origin/<BASE>...HEAD` and the issue: correctness, the repo's `CLAUDE.md`
conventions, a covering test. Edits nothing; returns pass or a list of findings. On findings, a sonnet subagent fixes them,
reruns `gate.sh` until PASS and commits. Stop after a pass or the third round.

## 9. Approve (subagent, model opus) and hand over
It reads the diff, the issue and the last review, and returns approve or escalate with a reason. Approve only if it does what
the issue asks, has a test, and touches no sensitive path (SENSITIVE, plus deleted or skipped tests).
Push. On approve, mark the MR ready (`glab mr update <branch> --ready` / `gh pr ready`).
Either way `stage.sh $ARGUMENTS ready-for-human "**Factory: <decision>.** <reason>"`. Ray merges; you never do. End with the MR link.
