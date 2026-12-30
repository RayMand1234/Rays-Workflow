#!/usr/bin/env bash
# mr.sh <title> <description>  — from a job worktree: push the branch and open a draft MR/PR into config "base"
# on config "forge" (gitlab: glab, github: gh). Prints the MR url. Only the open_mr tool calls this, after the gate passed.
set -euo pipefail
F=$(dirname "$0")
base=$(bash "$F/cfg.sh" base)
git push -q -u origin HEAD
if [ "$(bash "$F/cfg.sh" forge)" = github ]; then gh pr create --draft --base "$base" --title "$1" --body "$2"
else glab mr create --draft --target-branch "$base" --title "$1" --description "$2" --yes; fi
