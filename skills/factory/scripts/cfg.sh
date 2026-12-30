#!/usr/bin/env bash
# cfg.sh [key]  — read this project's factory config, ~/.factory/projects/<repo folder name>.json, laid over the plugin's
# defaults.json (objects merge key by key; arrays and values replace). No key: print the config's path; --json: the whole
# merged config. A key (dots for nesting, e.g. node.api) prints its value: arrays one item a line, objects as JSON, missing
# as nothing. Exits 2 when the project has no config. Works from the repo or any of its worktrees.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git rev-parse --path-format=absolute --git-common-dir | sed 's|/\.git$||')
file="$HOME/.factory/projects/$(basename "$repo").json"
[ $# -eq 0 ] && { echo "$file"; exit 0; }
[ "$1" = --json ] || [ -f "$file" ] || { echo "cfg.sh: no factory config at $file" >&2; exit 2; }
defaults="$here/../defaults.json"
command -v cygpath >/dev/null && { file=$(cygpath -m "$file"); defaults=$(cygpath -m "$defaults"); }
node --no-warnings -e '
  const fs = require("fs")
  const [defaultsPath, configPath, key] = process.argv.slice(1)
  const isObject = v => v && typeof v === "object" && !Array.isArray(v)
  const merge = (base, over) => isObject(base) && isObject(over)
    ? Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(over)])].map(k => [k, k in over ? merge(base[k], over[k]) : base[k]]))
    : over
  const config = merge(JSON.parse(fs.readFileSync(defaultsPath, "utf8")), fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, "utf8")) : {})
  const value = key === "--json" ? config : key.split(".").reduce((at, part) => at?.[part], config)
  if (value !== undefined && value !== null) console.log(Array.isArray(value) ? value.map(v => typeof v === "object" ? JSON.stringify(v) : v).join("\n") : typeof value === "object" ? JSON.stringify(value) : String(value))
' "$defaults" "$file" "$1"
