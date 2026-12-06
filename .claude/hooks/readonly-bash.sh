#!/usr/bin/env bash
# PreToolUse hook for Bash, declared in a read-only subagent's frontmatter (plugin-reviewer).
# A `tools` list that includes Bash still lets an agent change files, start servers or send
# requests through the shell, so this is an allowlist: every command in the line (split on |,
# ;, && and ||) must be one of the read commands below, and no redirect may write a file.
# Exit 2 blocks and returns stderr to the model. Fails closed.
set -uo pipefail

allowed='git diff, log, show, status, blame, grep, ls-files, rev-parse, merge-base, cat-file; grep, rg, sed (not -i), cat, head, tail, wc, ls, find (no -exec or -delete), sort, uniq, cut, tr, jq, diff, echo, printf, pwd, cd, basename, dirname, file, stat; npm run test:scripts or lint:docs; npx jest --testPathPatterns ...; npx tsc ... --noEmit; any of them behind `mise exec <tool> --` or `NODE_OPTIONS=...`'
block() { echo "Blocked: this agent is read-only. $1 Allowed: $allowed." >&2; exit 2; }

command -v jq >/dev/null || block "The guard needs jq, which is not installed."
cmd="$(jq -r '.tool_input.command // empty')" || block "The guard could not read the tool input."
[ -n "$cmd" ] || exit 0

case "$cmd" in *'$('*|*'`'*) block "Command substitution can run any command." ;; esac
# Quoted text is data (a grep pattern such as "=>"), so empty it before reading the line.
bare="$(printf '%s\n' "$cmd" | sed -E "s/'[^']*'/''/g; s/\"[^\"]*\"/\"\"/g")"
# Drop the redirects that write nothing: 2>&1, >&2, >/dev/null, 2>/dev/null, &>/dev/null.
bare="$(printf '%s\n' "$bare" | sed -E 's/[0-9]*>&[0-9]+//g; s/[0-9&]*>>?[[:space:]]*\/dev\/null//g')"
case "$bare" in *'>'*) block "The command redirects output to a file. Report the finding instead of writing it." ;; esac

# One simple command, as words (quotes were emptied, globbing is off).
check() {
  set -f
  # shellcheck disable=SC2086
  set -- $1
  set +f
  [ $# -gt 0 ] || return 0
  case "$1" in NODE_OPTIONS=*) shift ;; esac
  if [ "${1:-}" = mise ]; then
    [ "${2:-}" = exec ] && [ "${4:-}" = -- ] || block "Only \`mise exec <tool> -- <command>\` is allowed."
    shift 4
  fi
  [ $# -gt 0 ] || return 0
  local c="$1" a
  shift
  case "$c" in
    grep|cat|head|tail|wc|ls|uniq|cut|tr|jq|diff|echo|printf|pwd|cd|basename|dirname|file|stat) ;;
    sort|rg)
      for a in "$@"; do
        case "$a" in -o*|--output*|--pre*) block "$c $a writes a file or runs a command." ;; esac
      done ;;
    sed)
      for a in "$@"; do
        case "$a" in --in-place*) block "sed -i edits a file." ;; --*) ;; -*i*) block "sed -i edits a file." ;; esac
      done ;;
    find)
      for a in "$@"; do
        case "$a" in -exec|-execdir|-ok|-okdir|-delete|-fprint*|-fls) block "find $a runs a command or writes." ;; esac
      done ;;
    git)
      while [ $# -gt 0 ]; do
        case "$1" in -C|-c) shift 2 ;; -*) shift ;; *) break ;; esac
      done
      case "${1:-}" in
        diff|log|show|status|blame|grep|ls-files|rev-parse|merge-base|cat-file) ;;
        *) block "\`git ${1:-}\` is not a read command." ;;
      esac
      for a in "$@"; do
        case "$a" in --output*|-O*|--open-files-in-pager*) block "git $a writes a file or runs a pager command." ;; esac
      done ;;
    npm)
      [ "${1:-}" = run ] || block "Only \`npm run test:scripts\` and \`npm run lint:docs\` are allowed."
      shift
      [ "${1:-}" = --silent ] && shift
      case "${1:-}" in test:scripts|lint:docs) ;; *) block "\`npm run ${1:-}\` is not allowed." ;; esac ;;
    npx)
      case "${1:-}" in
        jest) case " $* " in *' --testPathPatterns'*) ;; *) block "npx jest needs --testPathPatterns: the whole suite is about 1,960 files." ;; esac ;;
        tsc) case " $* " in *' --noEmit '*) ;; *) block "npx tsc needs --noEmit." ;; esac ;;
        *) block "\`npx ${1:-}\` is not allowed." ;;
      esac ;;
    *) block "\`$c\` is not on the list." ;;
  esac
}

while IFS= read -r part; do
  check "$part"
done < <(printf '%s\n' "$bare" | awk '{ gsub(/\|\||&&|[|;&]/, "\n"); print }')
exit 0
