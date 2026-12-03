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

# `git`, then any global options (-C dir, -c k=v, --no-pager), then the subcommand.
git='(^|[;&|("'"'"'`[:space:]])git([[:space:]]+(-[cC][[:space:]]+[^[:space:]]+|--?[^[:space:]]+))*[[:space:]]+'
rest='[^;&|]*'
end='($|[;&|)"'"'"'`[:space:]])'
has() { printf '%s\n' "$cmd" | grep -Eq -- "$1"; }

if has "${git}(push|pull|merge|rebase)${rest}[[:space:]]upstream(/|${end})"; then
  block "this fork ports upstream commits one at a time and never pushes to, merges, pulls or rebases from upstream (AGENTS.md §11). Use the upstream-review skill."
fi
# While the current branch tracks upstream, a pull or merge of the tracking branch is an upstream merge.
tracked="$(git config "branch.$(git branch --show-current 2>/dev/null).remote" 2>/dev/null)"
if [ "$tracked" != upstream ]; then
  :
elif has "${git}pull([[:space:]]+-[^[:space:]]+)*[[:space:]]*(\$|[;&|)\"'\`])" || has "${git}(merge|rebase)${rest}(FETCH_HEAD|@\{u(pstream)?\})"; then
  block "this branch tracks upstream, so that command merges upstream (AGENTS.md §11). Use the upstream-review skill."
fi
if has "${git}push${rest}[[:space:]](--force[^[:space:]]*|-[a-zA-Z]*f[a-zA-Z]*|\+[^[:space:]]+)${end}"; then
  block "force-pushing is not allowed in this repo (AGENTS.md §8)."
fi
exit 0
