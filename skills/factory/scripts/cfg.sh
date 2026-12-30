#!/usr/bin/env bash
# cfg.sh [key]  — read this project's factory config, ~/.factory/projects/<repo folder name>.json.
# No key: print the config's path; --json: the whole config ({} when there is none). A key (dots for nesting, e.g. node.api) prints its value: arrays one item a line,
# objects as JSON, missing as nothing. Exits 2 when the project has no config. Works from the repo or any of its worktrees.
set -euo pipefail
repo=$(git rev-parse --path-format=absolute --git-common-dir | sed 's|/\.git$||')
file="$HOME/.factory/projects/$(basename "$repo").json"
[ $# -eq 0 ] && { echo "$file"; exit 0; }
[ "$1" = --json ] && [ ! -f "$file" ] && { echo "{}"; exit 0; } # the mods read defaults from an empty config
[ -f "$file" ] || { echo "cfg.sh: no factory config at $file" >&2; exit 2; }
command -v cygpath >/dev/null && file=$(cygpath -m "$file")
node --no-warnings -e '
  const config = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))
  const key = process.argv[2]
  const value = key === "--json" ? config : key.split(".").reduce((at, part) => at?.[part], config)
  if (value !== undefined && value !== null) console.log(Array.isArray(value) ? value.join("\n") : typeof value === "object" ? JSON.stringify(value) : String(value))
' "$file" "$1"
