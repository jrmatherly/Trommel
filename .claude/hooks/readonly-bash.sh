#!/usr/bin/env bash
# PreToolUse hook for Bash, declared in a read-only subagent's frontmatter (plugin-reviewer).
# The agent reads and searches with its Read, Grep and Glob tools; its shell is only for what
# those cannot do: git's read commands, one plugin's tests, the type check and the script and
# docs checks. Two layers keep a shell line to that:
#   1. Characters: letters, digits, space and `_ . / : @ , + = - | ; &` only, after the
#      redirects that write nothing are dropped. No quotes, `$`, braces, parentheses, globs,
#      backslashes or newlines, so quoting, expansion and substitution tricks cannot be written.
#   2. Words: every command split on | ; && || is on the list below, with the arguments listed.
# There is no `cd`: every allowed command runs from the project root, and from another folder
# `npx` could download and run a package of the same name.
# Exit 2 blocks and returns stderr to the model. Fails closed.
# shortcut: a check of command text, not a sandbox; an OS sandbox is the upgrade if this agent
# ever runs untrusted instructions.
set -uo pipefail

allowed='git diff, log, show, status, ls-files, rev-parse, merge-base, blame (global option -C only); ls; head and wc after a pipe; npx jest --testPathPatterns packages/plugins/<plugin-id>/ [--testPathIgnorePatterns e2e-spec] [--verbose] [--silent] [--no-coverage] [--listTests] [--passWithNoTests]; npx tsc -p <file> --noEmit; npm run test:scripts or lint:docs; any of them behind `mise exec node@<n> --` or `NODE_OPTIONS=--max-old-space-size=<n>`. No quotes or shell syntax. Read, search and list files with the Read, Grep and Glob tools'
block() { echo "Blocked: this agent's shell is read-only. $1 Allowed: $allowed." >&2; exit 2; }

command -v jq >/dev/null || block "The guard needs jq, which is not installed."
cmd="$(jq -r '.tool_input.command // empty')" || block "The guard could not read the tool input."
[ -n "$cmd" ] || exit 0

# Drop the redirects that write nothing: 2>&1 and >&2 (alone as a word), and >/dev/null forms.
bare="$(printf '%s' "$cmd" | sed -E 's/(^|[[:space:]])[0-9]?>&[0-9]([[:space:]]|$)/\1\2/g; s/(^|[[:space:]])[0-9&]?>>?[[:space:]]*\/dev\/null([[:space:]]|$)/\1\2/g')"
case "$bare" in *[!A-Za-z0-9\ _./:@,+=\|\;\&-]*) block "The command holds a character outside the allowed set (no quotes, \$, globs, brackets, redirects or newlines)." ;; esac

value_ok() { printf '%s' "$1" | grep -Eq '^[A-Za-z0-9_./:@,+=-]+$' && case "$1" in -*) false ;; esac; }

# One simple command, as words.
check() {
  set -f
  # shellcheck disable=SC2086
  set -- $1
  set +f
  [ $# -gt 0 ] || return 0
  case "$1" in
    NODE_OPTIONS=*)
      printf '%s' "$1" | grep -Eq '^NODE_OPTIONS=--max-old-space-size=[0-9]+$' || block "NODE_OPTIONS may only set --max-old-space-size."
      shift ;;
  esac
  if [ "${1:-}" = mise ]; then
    [ "${2:-}" = exec ] && [ "${4:-}" = -- ] && printf '%s' "${3:-}" | grep -Eq '^node@[0-9.]+$' ||
      block "Only \`mise exec node@<n> -- <command>\` is allowed."
    shift 4
  fi
  [ $# -gt 0 ] || return 0
  local c="$1" a prev='' n=0
  shift
  case "$c" in
    ls) ;;
    head|wc)
      for a in "$@"; do
        case "$a" in -n|-l|-c|-w|-[0-9]*|[0-9]*) ;; *) block "\`$c $a\` is not allowed; $c reads the pipe only." ;; esac
      done ;;
    git)
      while [ $# -gt 0 ]; do
        case "$1" in
          -C)
            # A relative folder inside the repo: another repo's .git/config could run a command.
            [ $# -ge 2 ] && value_ok "$2" && case "$2" in /*|..|../*|*/..|*/../*) false ;; esac ||
              block "git -C takes a relative folder inside the repo."
            shift 2 ;;
          --no-pager) shift ;;
          -*) block "git takes only the global option -C here." ;;
          *) break ;;
        esac
      done
      case "${1:-}" in
        diff|log|show|status|ls-files|rev-parse|merge-base|blame) ;;
        *) block "\`git ${1:-}\` is not a read command here." ;;
      esac
      # git accepts any unambiguous prefix of a long option, so match prefixes.
      for a in "$@"; do
        case "$a" in
          --oneline|--others|--ours|--output-indicator-*) ;;
          --o*|--ext*|--te*|--no-index*) block "git $a writes a file, runs a command or reads outside the repo." ;;
        esac
      done ;;
    npm)
      [ "${1:-}" = run ] || block "Only \`npm run test:scripts\` and \`npm run lint:docs\` are allowed."
      shift
      [ "${1:-}" = --silent ] && shift
      case "${1:-}" in test:scripts|lint:docs) ;; *) block "\`npm run ${1:-}\` is not allowed." ;; esac
      [ $# -eq 1 ] || block "npm run takes no extra arguments here." ;;
    npx)
      case "${1:-}" in
        jest)
          shift
          for a in "$@"; do
            case "$prev" in
              --testPathPatterns)
                printf '%s' "$a" | grep -Eq '^packages/plugins/[A-Za-z0-9_-]+/?$' || block "npx jest runs one plugin: --testPathPatterns packages/plugins/<plugin-id>/."
                n=$((n + 1)); prev=''; continue ;;
              --testPathIgnorePatterns) value_ok "$a" || block "Bad --testPathIgnorePatterns value."; prev=''; continue ;;
            esac
            case "$a" in
              --testPathPatterns|--testPathIgnorePatterns) prev="$a" ;;
              --verbose|--silent|--no-coverage|--listTests|--passWithNoTests) ;;
              *) block "\`npx jest $a\` is not allowed (one plugin, listed flags only, no other arguments)." ;;
            esac
          done
          [ -z "$prev" ] || block "$prev needs a value."
          [ "$n" -eq 1 ] || block "npx jest needs exactly one --testPathPatterns packages/plugins/<plugin-id>/: the whole suite is about 1,960 files." ;;
        tsc)
          shift
          for a in "$@"; do
            case "$prev" in -p|--project) value_ok "$a" || block "Bad tsc project path."; prev=''; continue ;; esac
            case "$a" in
              -p|--project) prev="$a" ;;
              --noEmit) n=$((n + 1)) ;;
              *) block "\`npx tsc $a\` is not allowed; only -p <file> --noEmit." ;;
            esac
          done
          [ -z "$prev" ] && [ "$n" -eq 1 ] || block "npx tsc needs -p <file> and --noEmit, once each." ;;
        *) block "\`npx ${1:-}\` is not allowed." ;;
      esac ;;
    *) block "\`$c\` is not on the list." ;;
  esac
}

while IFS= read -r part; do
  check "$part"
done < <(printf '%s\n' "$bare" | awk '{ gsub(/\|\||&&|[|;&]/, "\n"); print }')
exit 0
