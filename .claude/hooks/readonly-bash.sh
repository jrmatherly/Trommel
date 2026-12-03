#!/usr/bin/env bash
# PreToolUse hook for Bash, declared in a read-only subagent's frontmatter (plugin-reviewer).
# A `tools` list that includes Bash still lets an agent change files through the shell, so
# this blocks the shell forms that write. Exit 2 blocks and returns stderr to the model.
# shortcut: a pattern list, not a shell parser. It also stops a harmless `grep '=>'`; upgrade
# to an allowlist of commands if an agent ever needs to be held against a determined bypass.
set -uo pipefail

block() { echo "Blocked: this agent is read-only. $1" >&2; exit 2; }

command -v jq >/dev/null || block "The guard needs jq, which is not installed."
cmd="$(jq -r '.tool_input.command // empty')" || block "The guard could not read the tool input."
[ -n "$cmd" ] || exit 0

# Drop the redirects that write nothing: 2>&1, >&2, >/dev/null, 2>/dev/null.
bare="$(printf '%s\n' "$cmd" | sed -E 's/[0-9]*>&[0-9]+//g; s/[0-9&]*>>?[[:space:]]*\/dev\/null//g')"
has() { printf '%s\n' "$bare" | grep -Eq -- "$1"; }
start='(^|[;&|("'"'"'`[:space:]])'

has '>' && block "The command redirects output to a file. Report the finding instead of writing it."
has "${start}(tee|rm|mv|cp|mkdir|touch|chmod|ln|truncate|dd|patch)([[:space:]]|$)" && block "The command changes files."
has "${start}(sed|perl)[[:space:]]+(-[a-zA-Z]*[[:space:]]+)*-[a-zA-Z]*i" && block "The command edits a file in place."
has "${start}git([[:space:]]+(-[cC][[:space:]]+[^[:space:]]+|--?[^[:space:]]+))*[[:space:]]+(add|am|apply|checkout|cherry-pick|clean|commit|merge|mv|pull|push|rebase|reset|restore|revert|rm|stash|switch|tag)([[:space:]]|$)" && block "That git command changes the repository. Use diff, log, show or status."
has "${start}(npm|pnpm|yarn)[[:space:]]+(install|i|ci|add|remove|uninstall|update|publish)([[:space:]]|$)" && block "The command changes installed packages."
exit 0
