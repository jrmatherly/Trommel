#!/usr/bin/env bash
# PreToolUse hook for Bash. AGENTS.md §8 and §11: never force-push, and never push to, merge,
# pull or rebase from `upstream`. The deny rules in settings.json match command text from its
# start, so `git -C . push`, `bash -c '...'` and a `+refspec` get past them. This reads the
# whole command instead. It cannot see inside a script file that runs git.
# Exit 2 blocks the call and returns stderr to the model. Fails closed.
set -uo pipefail

block() { echo "Blocked: $1" >&2; exit 2; }

command -v jq >/dev/null || block "the git guard needs jq, which is not installed."
cmd="$(jq -r '.tool_input.command // empty')" || block "the git guard could not read the tool input."
case "$cmd" in *git*) ;; *) exit 0 ;; esac

# `git` (or a path to it), then any global options (-C dir, -c k=v, --no-pager), then the subcommand.
git='(^|[;&|("'"'"'`[:space:]/])git([[:space:]]+(-[cC][[:space:]]+[^[:space:]]+|--?[^[:space:]]+))*[[:space:]]+'
rest='[^;&|]*'
end='($|[;&|)"'"'"'`[:space:]])'
has() { printf '%s\n' "$cmd" | grep -Eq -- "$1"; }
hasi() { printf '%s\n' "$cmd" | grep -Eiq -- "$1"; } # case-insensitive: macOS resolves fetch_head too

# By remote name, by its ref (refs/remotes/upstream/…) or by its URL. A name held in a shell
# variable is not seen here; the CI job "Fork history" (.github/scripts/fork-history.sh) catches it.
if has "${git}(push|pull|merge|rebase|reset)([[:space:]]${rest})?[[:space:]](refs/remotes/)?upstream(/|${end})" ||
  hasi "${git}(push|pull|merge|rebase)[[:space:]]${rest}github\.com[:/]ever-co/ever-jobs"; then
  block "this fork ports upstream commits one at a time and never pushes to, merges, pulls or rebases from upstream (AGENTS.md §11). Use the upstream-review skill."
fi
# FETCH_HEAD holds whatever was fetched last, upstream included, whatever the branch tracks.
if hasi "${git}(merge|rebase)[[:space:]]${rest}FETCH_HEAD"; then
  block "FETCH_HEAD may hold upstream's branch, so merging or rebasing onto it can merge upstream (AGENTS.md §11). Name the branch, or use the upstream-review skill."
fi
# A bare pull, merge or rebase, or one of @{u}, acts on the tracked branch. The command may switch
# branch first, so the rule is on while any local branch tracks upstream or the command names upstream.
p="${CLAUDE_PROJECT_DIR:-.}"
if git -C "$p" config --get-regexp '^branch\..*\.remote$' 2>/dev/null | grep -q ' upstream$' || has '(^|[^{])upstream'; then
  # --abort, --continue, --skip and --quit only finish or drop a merge already under way.
  bare="$(printf '%s\n' "$cmd" | sed -E 's/(merge|rebase)[[:space:]]+--(abort|continue|skip|quit)//g')"
  if printf '%s\n' "$bare" | grep -Eq -- "${git}(pull|merge|rebase)([[:space:]]+-[^[:space:]]+)*[[:space:]]*(\$|[;&|)\"'\`<>]|[0-9]+>)" || hasi "${git}(merge|rebase)[[:space:]]${rest}@\{u(pstream)?\}"; then
    block "a branch here tracks upstream, or this command names it, so that command can merge upstream (AGENTS.md §11). Name the branch, or use the upstream-review skill."
  fi
fi
if has "${git}push${rest}[[:space:]](--force[^[:space:]]*|-[a-zA-Z]*f[a-zA-Z]*|\+[^[:space:]]+)${end}"; then
  block "force-pushing is not allowed in this repo (AGENTS.md §8)."
fi
exit 0
