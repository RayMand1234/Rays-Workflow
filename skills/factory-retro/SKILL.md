---
name: factory-retro
description: Learn from a factory run that needed more than one correction round - find why, record the lessons, and propose checks and CLAUDE.md lines as a draft MR for Ray. Started by the factory itself after such a run, or when Ray types /factory-retro <issue>.
argument-hint: <issue number>
---

# Factory retro: issue #$ARGUMENTS

The run for #$ARGUMENTS needed corrections (fixes after review, or builds again after a red gate). Find why, so the next run
gets it right the first time. Ground rules, scripts (`F`), config, waits and the `TLDR:` line are the factory skill's: read its
"Ground rules" first (`../factory/SKILL.md` next to this skill). Never merge. `ART=~/factory-runs/<repo>/$ARGUMENTS`,
`LESSONS=~/factory-runs/<repo>/lessons.jsonl`.

1. Gather what was corrected: `$ART/review-*.md`, `$ART/intake.md` and `$ART/spec.md` when present, the commits on the
   run's branch (`git log -p origin/<BASE>..origin/$ARGUMENTS-*`; the fix commits show what the first build missed), and the MR's comments.
2. One lesson per cause, not per finding: why did the first attempt miss it? Give each: `cause` (one line), `evidence`
   (file:line or commit), `where` it belongs, and the `proposal`:
   - `check`: a script could catch it (lint rule, test, a line in the gate).
   - `claude-md`: a project convention the builder didn't know; the exact line, and the CLAUDE.md nearest the code it is about.
   - `factory`: the factory's own prompts or defaults. `config`: a project config value. Record these two; don't change them yet.
   Read `$LESSONS` first: a cause already there is a repeat, say how often. A repeated `claude-md` lesson a script could catch becomes a `check`.
   Append each lesson as one JSON line `{"issue","cause","evidence","where","proposal","status":"proposed"}` to `$LESSONS`.
3. Wait on Ray with the lessons, each with its proposal. He picks, edits or drops each one.
4. Nothing picked for the repo → step 6. Else from the main repo `dir=$(bash $F/worktree.sh $ARGUMENTS retro)` (branch
   `$ARGUMENTS-retro` on BASE), and `EnterWorktree` there. Add each picked change, **additions only**:
   checks as the `factory-gate` skill's steps 3-5 say (they must pass on BASE; one that fails on existing code is dropped, say so);
   CLAUDE.md lines short and factual, next to the related rules.
5. Commit, then `mcp__factory__open_mr` (title `chore(retro): lessons from #$ARGUMENTS`, description: each lesson, its
   evidence and its change, ending `Related to #$ARGUMENTS`).
6. In `$LESSONS`, set each of this run's lessons' `status` to the MR link, `dropped`, or `recorded` (`factory`/`config`).
End with `TLDR: <n> lessons, <the MR link, or "none applied">`.
