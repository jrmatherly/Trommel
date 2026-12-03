#!/usr/bin/env bash
# SessionStart hook, `compact` matcher. Compaction summarises away the path-scoped rules in
# .claude/rules/ until a matching file is touched again, so the first edit after it can break
# one. This prints each rule file with its paths; stdout becomes context.
cd "${CLAUDE_PROJECT_DIR:-.}/.claude/rules" 2>/dev/null || exit 0
echo "Compaction dropped this repo's path-scoped rules. Before you edit a file under one of these paths, read the rule file named above it:"
awk 'FNR==1 { inpaths=0 } /^paths:/ { print "\n.claude/rules/" FILENAME; if ($0 != "paths:") print "  " $0; inpaths=1; next } /^---/ { inpaths=0 } inpaths' *.md
