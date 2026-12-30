#!/usr/bin/env bash
# worktree.sh <issue> <slug>  — a worktree for one factory job, on branch <issue>-<slug> from origin/<base>,
# beside the repo in ../<repo>-jobs/. Copies config "copy" (untracked files the app needs) and links config "link"
# (e.g. node_modules) from the main checkout. Prints the path. Reuses the worktree when it exists, so a job can resume.
set -euo pipefail
F=$(dirname "$0")
issue="${1:?issue}" slug="${2:?slug}" repo=$(git rev-parse --path-format=absolute --git-common-dir | sed 's|/\.git$||')
base=$(bash "$F/cfg.sh" base) branch="$issue-$slug" dir="$(dirname "$repo")/$(basename "$repo")-jobs/$issue-$slug"
if [ ! -d "$dir" ]; then
  git -C "$repo" fetch -q origin "$base"
  if git -C "$repo" show-ref -q --verify "refs/heads/$branch"; then git -C "$repo" worktree add -q "$dir" "$branch" >&2
  else git -C "$repo" worktree add -q -b "$branch" "$dir" "origin/$base" >&2; fi
fi
while read -r f; do
  if [ -n "$f" ] && [ -e "$repo/$f" ] && [ ! -e "$dir/$f" ]; then mkdir -p "$(dirname "$dir/$f")"; cp -r "$repo/$f" "$dir/$f"; fi
done <<<"$(bash "$F/cfg.sh" copy)"
# shortcut: a shared node_modules builds against the main checkout's deps; a job that changes dependencies escalates anyway.
while read -r m; do
  [ -n "$m" ] && [ -d "$repo/$m" ] && [ ! -e "$dir/$m" ] || continue
  mkdir -p "$(dirname "$dir/$m")"
  if command -v cygpath >/dev/null; then cmd //c mklink //J "$(cygpath -w "$dir/$m")" "$(cygpath -w "$repo/$m")" >/dev/null # a junction needs no admin
  else ln -s "$repo/$m" "$dir/$m"; fi
done <<<"$(bash "$F/cfg.sh" link)"
echo "$dir"
