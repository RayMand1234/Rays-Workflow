---
name: factory
description: Run the Dafeedback factory on one GitLab issue, from intake to a draft MR into dev handed to Ray. Use when Ray types /factory <issue>, or asks to run the factory or build an issue end to end.
argument-hint: <issue number>
---

# Factory job: issue #$ARGUMENTS

You run one issue through the stages below, in order. You are the session Ray talks to about this job,
so when a stage needs him, stop and ask; never guess past a wait.

## Ground rules
- Shell: Git Bash. `F=C:/Users/RayMandelevi/Documents/Dafeedback/.claude/skills/factory/scripts` (absolute: the skill is
  gitignored, so worktrees don't have it). Run each script with `bash`.
- `ART=~/factory-runs/$ARGUMENTS` (`mkdir -p` it). Keep every artifact there, never in the repo.
- Keep the issue's labels current with `bash $F/stage.sh <issue> <label> [comment]` at each stage named below.
- **Waiting on Ray:** run `bash $F/stage.sh <issue> needs-approval "<one line>"`, then end your turn with
  a last line `WAITING: <what you need>`. Ray answers in this chat; carry on from that stage.
- Show a file to Ray with `cmd //c start "" "$(cygpath -w <file>)"` (opens in his browser).
- Never: push to `dev`/`prod`, run migrations, touch any database or `postgre-*` MCP, commit `.npmrc`/`config.js`/env files/tokens,
  delete or skip tests, edit `package.json`, lockfiles, `.gitlab-ci.yml` or Dockerfiles.
- Touch only `Backend/` and `Frontend/`. `Frontend-new/`, `DB/`, CI → escalate to Ray.
- Subagents: pass each one the paths it needs (`$ART`, the worktree); they don't see this chat.

## 1. Fetch
`stage.sh $ARGUMENTS factory-planning`. Read `glab issue view $ARGUMENTS --comments`,
`glab api "projects/:id/issues/$ARGUMENTS/links"` and `glab mr list --target-branch dev`.

## 2. Intake (subagent, model opus)
It reads the issue, root `CLAUDE.md`, `docs/icm/CLAUDE.md` and the icm cards the issue touches, edits nothing, and returns:
- decision: `accept`, `split`, `needs-info` or `reject`.
- **split** when the work does more than one job, or needs more than about 300 changed lines.
  It then returns the parts: a title, two lines of why, and the order (which part blocks which). Each part must be buildable alone.
- apps (`Backend`/`Frontend`), ui (changes what a user sees), db (migration/entity/schema), small (low risk, one app,
  no ui, no db, about one screen of diff), risk (`low`/`high`: auth, permissions, impersonation, data loss → high),
  icm cards to read, blocked_by (open issues/MRs this one needs merged first, not mere topic overlap), questions, a summary.

Write it to `$ART/intake.md`. Then:
- `needs-info`, `reject`, db, or out-of-scope → wait on Ray with the questions or reason. His answer overrides the issue.
- `split` → wait on Ray with the parts. On his OK (and his edits): create each part with
  `glab issue create --title ... --description "<2-4 lines>. Split from #$ARGUMENTS."` (issues stay short), link the order with
  `glab api -X POST "projects/:id/issues/<blocker>/links" -f target_project_id=<project id> -f target_issue_iid=<blocked> -f link_type=blocks`,
  comment the list on #$ARGUMENTS, `stage.sh $ARGUMENTS none`, and stop. The job is done.
- blocked_by still open → wait on Ray: build on dev, build on top of the blocker's branch, or stop.

## 3. Worktree
Pick a short kebab slug from the issue title. From the main repo, `dir=$(bash $F/worktree.sh $ARGUMENTS <slug>)`
(it lands in `../Dafeedback-jobs/`), then `EnterWorktree` with that path. Its `node_modules` are junctions into the main repo:
never `rm -rf` the worktree or `git worktree remove` it; only `bash $F/worktree-remove.sh <path>`, and only when Ray asks.
If Ray chose "build on top", `git merge origin/<blocker>-*` there first.

## 4. Design (ui only; subagent, model sonnet)
It reads `Frontend/CLAUDE.md`, `Frontend/dafeedback-design-system/README.md`, `Frontend/src/Providers/ThemeProvider/tokens.ts`,
the icm cards and the screen's components, and writes 3 genuinely different options to `$ART/design/option-{1,2,3}.html`:
the real screen in context, Hebrew, `dir="rtl"`, realistic mock data, token values only, inline CSS, no external URLs.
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
`stage.sh $ARGUMENTS factory-building`. It works in the worktree, reads the icm cards, `$ART/spec.md`, the picked design
and Ray's answers, follows `CLAUDE.md` and the per-app `CLAUDE.md` (functional style, lodash/fp, small diff),
adds or updates a test, runs `bash $F/gate.sh "<apps>"` from the worktree root until it prints `PASS`, and commits with a message ending in
`Closes #$ARGUMENTS`. It does not push. If it can't reach PASS, stop: `stage.sh $ARGUMENTS ready-for-human` and wait on Ray.

## 7. Draft MR
Call the `mcp__factory-guard__open_mr` tool with the worktree path, the apps, the issue title and a description ending
`Closes #$ARGUMENTS`. It reruns the gate and pushes and opens the draft MR only on PASS; raw `glab mr create` is blocked.
On a gate failure, go back to stage 6. Then `stage.sh $ARGUMENTS factory-review`. Review fixes are pushed with `git push`.

## 8. Review (max 3 rounds)
A fresh reviewer subagent (model sonnet) reads `git diff origin/dev...HEAD` and the issue: correctness, the repo's `CLAUDE.md`
conventions, a covering test. Edits nothing; returns pass or a list of findings. On findings, a sonnet subagent fixes them,
reruns `gate.sh` until PASS and commits. Stop after a pass or the third round.

## 9. Approve (subagent, model opus) and hand over
It reads the diff, the issue and the last review, and returns approve or escalate with a reason. Approve only if it does what
the issue asks, has a test, and touches no sensitive path (auth, permissions, impersonation, migrations, entities, typeorm, CI,
Dockerfiles, package.json, lockfiles, envs, `.npmrc`, `config.js`, deleted or skipped tests).
Push. On approve: `glab mr update <branch> --ready`. Either way `stage.sh $ARGUMENTS ready-for-human "**Factory: <decision>.** <reason>"`.
Ray merges; you never do. End with the MR link.
