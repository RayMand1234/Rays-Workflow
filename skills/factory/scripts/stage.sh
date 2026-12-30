#!/usr/bin/env bash
# stage.sh <issue> <label> [comment]  — keep exactly one factory label on the issue (GitLab or GitHub, config "forge"),
# optionally comment, and record a stage event. label: factory-planning|factory-building|factory-review|needs-approval|ready-for-human|none
set -euo pipefail
F=$(dirname "$0")
issue="${1:?issue}" label="${2:?label}" comment="${3:-}"
others=$(tr , "\n" <<<"factory-planning,factory-building,factory-review,needs-approval,ready-for-human" | grep -vx "$label" | paste -sd,)
if [ "$(bash "$F/cfg.sh" forge)" = github ]; then
  gh issue edit "$issue" --remove-label "$others" >/dev/null 2>&1 || true # shortcut: gh refuses labels the repo lacks; create them once
  [ "$label" != none ] && gh issue edit "$issue" --add-label "$label" >/dev/null
  [ -z "$comment" ] || gh issue comment "$issue" -b "$comment" >/dev/null
else
  args=(--unlabel "$others"); [ "$label" != none ] && args+=(--label "$label")
  glab issue update "$issue" "${args[@]}" >/dev/null
  [ -z "$comment" ] || glab issue note "$issue" -m "$comment" >/dev/null
fi
repo=$(basename "$(git rev-parse --path-format=absolute --git-common-dir | sed 's|/\.git$||')")
bash "$F/event.sh" "{\"ts\":\"$(date -u +%FT%TZ)\",\"kind\":\"stage\",\"project\":\"$repo\",\"issue\":\"$issue\",\"stage\":\"$label\"}"
echo "#$issue -> $label"
