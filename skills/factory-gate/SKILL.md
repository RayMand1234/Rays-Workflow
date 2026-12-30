---
name: factory-gate
description: Turn the factory reviewers' checkable findings into new checks in the project's gate, as a draft MR for Ray. Use when Ray types /factory-gate or asks to run the factory gate loop.
---

# Factory gate loop

Reviewers mark a finding `checkable` when a script could have caught it; they land in `~/factory-runs/<repo>/checkable.jsonl`.
You turn them into checks so the gate catches them next time. Ground rules, scripts (`F`), config and waits are the
factory skill's: read its "Ground rules" first (it is `../factory/SKILL.md` next to this skill). Never merge.

1. Read `checkable.jsonl`. None → end with `TLDR: no checkable findings`. Group findings that one check would catch.
2. Show Ray the groups, each with the check you would add (a lint rule, a test, a line in the gate script) and where. Wait for his pick.
3. From the main repo, `dir=$(bash $F/worktree.sh gate <yyyymmdd>)` (branch `gate-<yyyymmdd>` on BASE). Add each picked check there:
   **additions only**, never delete or loosen a rule, never edit an existing test. A new dependency, CI or Docker change → wait on Ray.
4. The new checks must pass on the current BASE: run `bash $F/gate.sh` for each app they touch until PASS. A check that would
   fail on existing code is wrong for now: drop it and say so.
5. `bash $F/additions-only.sh` must print nothing; if it prints lines, wait on Ray with them.
6. Commit, then `mcp__factory__open_mr` (title `chore(gate): <the checks>`, description: each check and the findings it covers).
7. Move the findings you handled from `checkable.jsonl` to `checkable-done.jsonl` (same folder). Keep the rest.
End with `TLDR: <n> checks added: <MR link>`.
