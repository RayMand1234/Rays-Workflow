#!/usr/bin/env bash
# additions-only.sh  — print every line this branch deletes or changes against origin/<base>; nothing means additions only.
set -euo pipefail
base=$(bash "$(dirname "$0")/cfg.sh" base)
git fetch -q origin "$base"
git diff --unified=0 "origin/$base...HEAD" | grep -E '^-[^-]|^-$' || true
