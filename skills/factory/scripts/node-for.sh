#!/usr/bin/env bash
# node-for.sh <major>  — print the bin folder of the newest installed Node <major> (nvm-windows or nvm), or fail.
# Picked per call instead of `nvm use`, so jobs running side by side don't switch each other's Node.
v="${1:?major}"
roots=()
[ -n "${NVM_HOME:-}" ] && roots+=("$( (command -v cygpath >/dev/null && cygpath -u "$NVM_HOME") || echo "$NVM_HOME")")
[ -d "${NVM_DIR:-$HOME/.nvm}/versions/node" ] && roots+=("${NVM_DIR:-$HOME/.nvm}/versions/node")
for root in "${roots[@]}"; do
  dir=$(ls -d "$root"/v"$v".* 2>/dev/null | sort -V | tail -1)
  [ -n "$dir" ] && { [ -d "$dir/bin" ] && echo "$dir/bin" || echo "$dir"; exit 0; }
done
echo "node-for.sh: Node $v is not installed: run \`nvm install $v\`" >&2; exit 1
