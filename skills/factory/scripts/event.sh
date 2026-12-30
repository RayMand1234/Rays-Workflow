#!/usr/bin/env bash
# event.sh '<json object>'  — record one factory event: a line in ~/factory-runs/events.jsonl, and Splunk HEC when configured.
# shortcut: no retry or queue for Splunk; a failed send only lives in the local file. Upgrade when Splunk is the source of truth.
set -uo pipefail
json="${1:?json}"
mkdir -p ~/factory-runs && printf '%s\n' "$json" >> ~/factory-runs/events.jsonl
if [ -n "${SPLUNK_HEC_URL:-}" ] && [ -n "${SPLUNK_HEC_TOKEN:-}" ]; then
  curl -s -m 5 -k "$SPLUNK_HEC_URL/services/collector/event" -H "Authorization: Splunk $SPLUNK_HEC_TOKEN" \
    -d "{\"sourcetype\":\"dafeedback:factory\",\"event\":$json}" >/dev/null || echo "event.sh: Splunk send failed" >&2
fi
