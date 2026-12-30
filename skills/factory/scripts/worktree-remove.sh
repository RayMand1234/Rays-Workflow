#!/usr/bin/env bash
# worktree-remove.sh <worktree path>  — remove a factory worktree once its MR merged.
# Unlinks the node_modules junctions first: deleting through them would wipe the main repo's node_modules.
set -euo pipefail
dir="${1:?worktree path}"
for m in Backend/node_modules Frontend/node_modules; do
  [ -e "$dir/$m" ] && cmd //c rmdir "$(cygpath -w "$dir/$m")" # rmdir on a junction removes the link only
done
git worktree remove --force "$dir"
