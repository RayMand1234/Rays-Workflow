#!/usr/bin/env bash
# worktree-remove.sh <worktree path>  — remove a factory worktree once its MR merged.
# Unlinks config "link" first: deleting through a link would wipe the main checkout's copy.
set -euo pipefail
F=$(dirname "$0") dir="${1:?worktree path}"
while read -r m; do
  [ -n "$m" ] && [ -L "$dir/$m" -o -d "$dir/$m" ] || continue
  if command -v cygpath >/dev/null; then cmd //c rmdir "$(cygpath -w "$dir/$m")"; else rm "$dir/$m"; fi # removes the link only
done <<<"$(cd "$dir" && bash "$F/cfg.sh" link)"
git -C "$dir" worktree remove --force "$dir"
