#!/usr/bin/env bash
# title.sh <issue> — print the issue's title (for the jobs pane).
set -euo pipefail
F=$(dirname "$0")
if [ "$(bash "$F/cfg.sh" forge)" = github ]; then
  gh issue view "$1" --json title --jq .title
else
  glab api "projects/:id/issues/$1" | node --no-warnings -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).title))'
fi
