#!/usr/bin/env bash
# PreToolUse hook for Write|Edit. AGENTS.md hard rule 1: TypeScript only under apps/ and
# packages/. Test fixtures are the one exception (captured upstream bundles are .js).
# Exit 2 blocks the tool call and returns stderr to the model.
set -euo pipefail

file="$(jq -r '.tool_input.file_path // empty')"
[ -n "$file" ] || exit 0

root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
rel="${file#"$root"/}"

case "$rel" in
  */__tests__/fixtures/*) exit 0 ;;
  apps/*.js|apps/*.cjs|apps/*.mjs|apps/*.py|packages/*.js|packages/*.cjs|packages/*.mjs|packages/*.py)
    echo "Blocked: $rel. Source under apps/ and packages/ is TypeScript only (AGENTS.md rule 1). Write a .ts file; only __tests__/fixtures/ may hold .js." >&2
    exit 2 ;;
esac
exit 0
