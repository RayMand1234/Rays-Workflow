#!/usr/bin/env bash
# pick.sh  — print the open issues labelled with config "pick.label" (default ready-for-agent), one number a line, oldest first.
set -euo pipefail
F=$(dirname "$0")
label=$(bash "$F/cfg.sh" pick.label)
if [ "$(bash "$F/cfg.sh" forge)" = github ]; then
  gh issue list --label "$label" --state open --json number --jq 'sort_by(.number) | .[].number'
else
  glab api "projects/:id/issues?labels=$label&state=opened&order_by=created_at&sort=asc&per_page=100" |
    node --no-warnings -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>JSON.parse(s).forEach(i=>console.log(i.iid)))'
fi
