#!/usr/bin/env bash
# worktree.sh <issue> <slug>  — a worktree for one factory job, on branch <issue>-<slug> from origin/dev,
# beside the repo in ../Dafeedback-jobs/. Copies the untracked config and links node_modules. Prints the path.
# Reuses the worktree when it already exists, so a job can be resumed.
set -euo pipefail
issue="${1:?issue}" slug="${2:?slug}" repo=$(git rev-parse --path-format=absolute --git-common-dir | sed 's|/\.git$||')
branch="$issue-$slug" dir="$(dirname "$repo")/Dafeedback-jobs/$issue-$slug"
if [ ! -d "$dir" ]; then
  git -C "$repo" fetch -q origin dev
  if git -C "$repo" show-ref -q --verify "refs/heads/$branch"; then git -C "$repo" worktree add -q "$dir" "$branch" >&2
  else git -C "$repo" worktree add -q -b "$branch" "$dir" origin/dev >&2; fi
fi
for f in .npmrc Backend/.npmrc Frontend/.npmrc Backend/src/common/envs/.env Frontend/config.js; do
  if [ -f "$repo/$f" ] && [ ! -e "$dir/$f" ]; then mkdir -p "$(dirname "$dir/$f")"; cp "$repo/$f" "$dir/$f"; fi
done
# shortcut: shared node_modules (a junction, no admin needed), so a change to package.json builds against stale deps (it escalates anyway).
for m in Backend/node_modules Frontend/node_modules; do
  if [ -d "$repo/$m" ] && [ ! -e "$dir/$m" ]; then cmd //c mklink //J "$(cygpath -w "$dir/$m")" "$(cygpath -w "$repo/$m")" >/dev/null; fi
done
echo "$dir"
