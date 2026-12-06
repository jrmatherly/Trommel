#!/usr/bin/env bash
# PreToolUse hook for Write|Edit and Bash. AGENTS.md hard rule 1: TypeScript only under apps/
# and packages/, and CLAUDE.md house style: scripts/ too. Test fixtures are the one exception
# (captured upstream bundles are .js). For Bash it checks the targets of `>`, `>>` and `tee`.
# Exit 2 blocks the tool call and returns stderr to the model. Fails closed: without jq, or
# on input it cannot parse, the call is blocked.
# This is the early warning; scripts/__tests__/typescript-only.spec.ts checks what is tracked.
# shortcut: the Bash check reads redirect targets from the command text, so a file written by a
# program (cp, mv, a script), a target built by expansion or a write after a `cd` is not seen. `Edit` deny rules would cover more, but their `!`
# carve-out for __tests__/fixtures/ did not take effect on Claude Code 2.1.335; retry them then.
set -uo pipefail

block() { echo "Blocked: $1" >&2; exit 2; }

command -v jq >/dev/null || block "the TypeScript-only guard needs jq, which is not installed."
input="$(cat)"
file="$(printf '%s' "$input" | jq -r '.tool_input.file_path // empty')" || block "the TypeScript-only guard could not read the tool input."
cmd="$(printf '%s' "$input" | jq -r '.tool_input.command // empty')"

# scripts/ is matched from the project root only, so a skill's own scripts/ folder is left alone.
project="${CLAUDE_PROJECT_DIR:-$PWD}"

# A relative path is read from the project root; `.` and `..` are resolved lexically, so
# `../x/out.json` passes and `packages/x/../../scripts/a.js` is still seen as scripts/.
resolve() {
  local p="$1" seg out=()
  case "$p" in /*) ;; *) p="$project/$p" ;; esac
  IFS=/ read -ra segs <<< "$p"
  for seg in "${segs[@]}"; do
    case "$seg" in
      ''|.) ;;
      ..) [ "${#out[@]}" -gt 0 ] && out=("${out[@]:0:${#out[@]}-1}") ;;
      *) out+=("$seg") ;;
    esac
  done
  [ "${#out[@]}" -gt 0 ] && printf '/%s' "${out[@]}" || printf '/'
}

root="$(resolve "$project" | tr '[:upper:]' '[:lower:]')"

blocked_ext() { case "$1" in *.js|*.cjs|*.mjs|*.jsx|*.py) return 0 ;; esac; return 1; }
why="Source under apps/, packages/ and scripts/ is TypeScript only (AGENTS.md rule 1). Write a .ts file; only __tests__/fixtures/ may hold .js."

check_path() {
  # Compare case-insensitively (macOS) and on the whole path, so a relative path, a worktree
  # copy and a path given from outside the project root are all covered.
  local raw path
  raw="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
  # A shell command may run in a subfolder, so the root is only a guess for a path that starts
  # by climbing: refuse one that names apps/, packages/ or scripts/ wherever it lands.
  case "$raw" in
    /*|*__tests__/fixtures/*) ;;
    ../*|./../*) case "/$raw" in */apps/*|*/packages/*|*/scripts/*) blocked_ext "$raw" && block "$1. $why" ;; esac ;;
  esac
  path="$(resolve "$1" | tr '[:upper:]' '[:lower:]')"
  case "$path" in
    */__tests__/fixtures/*) return 0 ;;
    */apps/*|*/packages/*|"$root"/scripts/*|"$root"/.claude/worktrees/*/scripts/*)
      blocked_ext "$path" && block "$1. $why" ;;
  esac
}

if [ -n "$file" ]; then
  check_path "$file"
elif [ -n "$cmd" ]; then
  case "$cmd" in *[jJ][sS]*|*.[pP][yY]*) ;; *) exit 0 ;; esac
  while IFS= read -r target; do
    [ -n "$target" ] && check_path "$target"
  done < <(printf '%s\n' "$cmd" | grep -Eo "(>[>|&]?|(^|[;&|[:space:]])tee([[:space:]]+-[a-z]+)*)[[:space:]]*[\"']?[^[:space:];&|<>\"']+" | sed -E "s/^.*[[:space:]>&|\"']//")
fi
exit 0
