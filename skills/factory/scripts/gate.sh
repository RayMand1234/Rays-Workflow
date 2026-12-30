#!/usr/bin/env bash
# gate.sh "[apps]"  — run the project's gate from the worktree root: config "gate" once per app ({app} replaced),
# or once for the whole repo when no apps are given, each on the app's Node from config "node" when set.
# Prints PASS or FAIL plus the failing output tail; always exits 0 so the caller branches on the text.
F=$(dirname "$0")
gate=$(bash "$F/cfg.sh" gate) || { echo "FAIL no factory config: $(bash "$F/cfg.sh")"; exit 0; }
[ -n "$gate" ] || { echo "FAIL the config has no \"gate\" command"; exit 0; }
known=$(bash "$F/cfg.sh" apps)
git fetch -q origin "$(bash "$F/cfg.sh" base)" 2>/dev/null
out=""; ok=1
for app in ${1:-.}; do
  [ "$app" = . ] || grep -qx "$app" <<<"$known" || { echo "FAIL unknown app $app (config apps: $(echo $known))"; exit 0; }
  path=$PATH; v=$(bash "$F/cfg.sh" "node.$app")
  if [ -n "$v" ]; then dir=$(bash "$F/node-for.sh" "$v" 2>&1) || { echo "FAIL $dir"; exit 0; }; path="$dir:$PATH"; fi
  if ! log=$(PATH="$path" bash -c "${gate//\{app\}/$app}" 2>&1); then ok=0; out+=$'\n'"== $app"$'\n'"$(tail -60 <<<"$log")"; fi
done
if ((ok)); then echo PASS; else echo "FAIL$out"; fi
