#!/usr/bin/env bash
# gate.sh "<apps>"  — run checks.sh for each app (space separated) on that app's Node version, from the repo root.
# Prints PASS or FAIL plus the failing output tail; always exits 0 so the caller branches on the text.
# Picks Node from nvm-windows' folder per call (no global `nvm use`), so jobs running side by side don't clash.
git fetch -q origin dev
out=""; ok=1
for app in $1; do
  case "$app" in Backend) v=20 ;; Frontend) v=16 ;; *) echo "FAIL unknown app $app"; exit 0 ;; esac
  node_dir=$(ls -d "$(cygpath -u "$NVM_HOME")"/v$v.* 2>/dev/null | sort -V | tail -1)
  [ -n "$node_dir" ] || { echo "FAIL Node $v is not installed: run \`nvm install $v\`"; exit 0; }
  if ! log=$(PATH="$node_dir:$PATH" ./checks.sh "$app" 2>&1); then
    ok=0; out+=$'\n'"== $app"$'\n'"$(tail -60 <<<"$log")"
  fi
done
if ((ok)); then echo PASS; else echo "FAIL$out"; fi
