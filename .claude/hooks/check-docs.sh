#!/usr/bin/env bash
# Stop hook. `npm run lint:docs` must pass after any change under docs/ or .specify/
# (CLAUDE.md, Checks). Runs only when those trees differ from HEAD, and once per state of them.
# Exit 2 keeps the turn going and returns stderr to the model.
# shortcut: skipped when dependencies are not installed, so a checkout without node_modules
# gets no check here; CI still runs the lint.
set -uo pipefail

command -v jq >/dev/null || exit 0
[ "$(jq -r '.stop_hook_active // false')" = "true" ] && exit 0
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
[ -x node_modules/.bin/ts-node ] || exit 0

state="$(git status --porcelain -- docs .specify 2>/dev/null)"
[ -n "$state" ] || exit 0
key="$( { printf '%s\n' "$state"; git diff HEAD -- docs .specify; } | git hash-object --stdin)"
stamp="$(git rev-parse --git-dir)/claude-docs-lint-ok"
[ "$(cat "$stamp" 2>/dev/null)" = "$key" ] && exit 0

if out="$(npm run --silent lint:docs 2>&1)"; then
  printf '%s' "$key" > "$stamp"
  exit 0
fi
{ echo "npm run lint:docs fails after your change under docs/ or .specify/. Fix it before you finish:"; printf '%s\n' "$out" | tail -40; } >&2
exit 2
