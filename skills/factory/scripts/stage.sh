#!/usr/bin/env bash
# stage.sh <issue> <label> [comment]  — keep exactly one factory label on the issue, optionally comment.
# label is one of factory-planning|factory-building|factory-review|factory-merging|ready-for-human|needs-info|wontfix|none
set -euo pipefail
issue="${1:?issue}" label="${2:?label}" comment="${3:-}"
all="factory-planning,factory-building,factory-review,factory-merging,ready-for-agent,needs-approval"
args=(--unlabel "$(tr , "\n" <<<"$all" | grep -vx "$label" | paste -sd,)") # never remove the label being set
[ "$label" != none ] && args+=(--label "$label")
glab issue update "$issue" "${args[@]}" >/dev/null
[ -z "$comment" ] || glab issue note "$issue" -m "$comment" >/dev/null
bash "$(dirname "$0")/event.sh" "{\"ts\":\"$(date -u +%FT%TZ)\",\"kind\":\"stage\",\"issue\":\"$issue\",\"stage\":\"$label\"}"
echo "#$issue -> $label"
