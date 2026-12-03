#!/usr/bin/env bash
# PreToolUse hook for Write|Edit. AGENTS.md hard rule 1: TypeScript only under apps/ and
# packages/. Test fixtures are the one exception (captured upstream bundles are .js).
# Exit 2 blocks the tool call and returns stderr to the model. Fails closed: without jq, or
# on input it cannot parse, the edit is blocked.
set -uo pipefail

block() { echo "Blocked: $1" >&2; exit 2; }

command -v jq >/dev/null || block "the TypeScript-only guard needs jq, which is not installed."
file="$(jq -r '.tool_input.file_path // empty')" || block "the TypeScript-only guard could not read the tool input."
[ -n "$file" ] || exit 0

# Compare case-insensitively (macOS) and on the whole path, so a relative path, a worktree
# copy and a path given from outside the project root are all covered.
path="/$(printf '%s' "$file" | tr '[:upper:]' '[:lower:]')"
case "$path" in */../*) block "$file contains '..'. Give the real path." ;; esac

case "$path" in
  */__tests__/fixtures/*) exit 0 ;;
  */apps/*|*/packages/*)
    case "$path" in
      *.js|*.cjs|*.mjs|*.jsx|*.py)
        block "$file. Source under apps/ and packages/ is TypeScript only (AGENTS.md rule 1). Write a .ts file; only __tests__/fixtures/ may hold .js." ;;
    esac ;;
esac
exit 0
