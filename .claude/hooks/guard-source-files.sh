#!/usr/bin/env bash
# PreToolUse hook for Write|Edit and Bash. AGENTS.md hard rule 1: TypeScript only under apps/
# and packages/, and CLAUDE.md house style: scripts/ too. Test fixtures are the one exception
# (captured upstream bundles are .js). For Bash it checks the targets of `>`, `>>` and `tee`.
# Exit 2 blocks the tool call and returns stderr to the model. Fails closed: without jq, or
# on input it cannot parse, the call is blocked.
# shortcut: the Bash check reads redirect targets from the command text, so a file written by a
# program (cp, mv, a script) is not seen. `Edit` deny rules would cover more, but their `!`
# carve-out for __tests__/fixtures/ did not take effect on Claude Code 2.1.335; retry them then.
set -uo pipefail

block() { echo "Blocked: $1" >&2; exit 2; }

command -v jq >/dev/null || block "the TypeScript-only guard needs jq, which is not installed."
input="$(cat)"
file="$(printf '%s' "$input" | jq -r '.tool_input.file_path // empty')" || block "the TypeScript-only guard could not read the tool input."
cmd="$(printf '%s' "$input" | jq -r '.tool_input.command // empty')"

# scripts/ is matched from the project root only, so a skill's own scripts/ folder is left alone.
root="$(printf '%s' "${CLAUDE_PROJECT_DIR:-$PWD}" | tr '[:upper:]' '[:lower:]')"

check_path() {
  # Compare case-insensitively (macOS) and on the whole path, so a relative path, a worktree
  # copy and a path given from outside the project root are all covered.
  local path="/$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
  case "$path" in */../*) block "$1 contains '..'. Give the real path." ;; esac
  case "$path" in
    */__tests__/fixtures/*) return 0 ;;
    */apps/*|*/packages/*|"/$root"/scripts/*|/scripts/*|/./scripts/*)
      case "$path" in
        *.js|*.cjs|*.mjs|*.jsx|*.py)
          block "$1. Source under apps/, packages/ and scripts/ is TypeScript only (AGENTS.md rule 1). Write a .ts file; only __tests__/fixtures/ may hold .js." ;;
      esac ;;
  esac
}

if [ -n "$file" ]; then
  check_path "$file"
elif [ -n "$cmd" ]; then
  case "$cmd" in *[jJ][sS]*|*.[pP][yY]*) ;; *) exit 0 ;; esac
  while IFS= read -r target; do
    [ -n "$target" ] && check_path "$target"
  done < <(printf '%s\n' "$cmd" | grep -Eo "(>>?|(^|[;&|[:space:]])tee([[:space:]]+-[a-z]+)*)[[:space:]]*[\"']?[^[:space:];&|<>\"']+" | sed -E "s/^.*[[:space:]>\"']//")
fi
exit 0
