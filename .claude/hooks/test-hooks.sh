#!/usr/bin/env bash
# Self-check for the hook scripts in this folder. Run it after changing one:
#   .claude/hooks/test-hooks.sh
# Each case pipes a tool input to a hook and compares the exit code (2 = blocked, 0 = allowed).
cd "$(dirname "$0")" || exit 1
export CLAUDE_PROJECT_DIR="$(cd ../.. && pwd)"
fail=0

check() { # hook, expected exit, JSON input
  printf '%s' "$3" | "./$1" >/dev/null 2>&1
  got=$?
  [ "$got" = "$2" ] && return
  echo "FAIL $1: expected $2, got $got for $3"
  fail=1
}
file() { check guard-source-files.sh "$1" "{\"tool_input\":{\"file_path\":\"$2\"}}"; }
git_()  { check guard-git.sh "$1" "$(jq -n --arg c "$2" '{tool_input:{command:$c}}')"; }
ro()    { check readonly-bash.sh "$1" "$(jq -n --arg c "$2" '{tool_input:{command:$c}}')"; }

file 2 "$CLAUDE_PROJECT_DIR/packages/common/src/a.js"
file 2 "apps/api/src/a.py"
file 2 "$CLAUDE_PROJECT_DIR/scripts/a.js"
file 2 "scripts/tools/a.mjs"
file 2 "packages/x/../a.js"
file 0 "packages/plugins/source-x/__tests__/fixtures/a.js"
file 0 "$CLAUDE_PROJECT_DIR/apps/api/src/a.ts"
file 0 "$CLAUDE_PROJECT_DIR/jest.config.js"
file 0 "$CLAUDE_PROJECT_DIR/.claude/skills/x/scripts/a.py"
check guard-source-files.sh 2 'not json'
src_() { check guard-source-files.sh "$1" "$(jq -n --arg c "$2" '{tool_input:{command:$c}}')"; }
src_ 2 'echo x > packages/common/src/a.js'
src_ 2 'node gen.js >> "apps/api/src/a.mjs"'
src_ 2 'curl -s example.com | tee scripts/a.py'
src_ 2 'cat a | tee -a ./scripts/b.js'
src_ 0 'curl -s example.com > packages/plugins/source-x/__tests__/fixtures/a.js'
src_ 0 'npx jest packages/common 2>&1 | head -5'
src_ 0 'echo x > packages/common/src/a.ts'
src_ 0 'node scripts/a.js > /dev/null'
# `..` is resolved against the project root, not refused.
src_ 0 'echo x > ../scratch/out.json'
src_ 0 'npx jest > ../out.log'
file 0 "packages/../jest.config.js"
file 2 "$CLAUDE_PROJECT_DIR/../$(basename "$CLAUDE_PROJECT_DIR")/scripts/a.js"
src_ 2 "echo x > ../$(basename "$CLAUDE_PROJECT_DIR")/packages/common/src/a.js"
file 2 "apps/x/../../scripts/a.js"
# The shell may sit in a subfolder, so a climb into scripts/ is refused wherever it lands.
src_ 2 'cd apps/api && echo x > ../../scripts/a.js'
src_ 2 'echo x > ../../scripts/tools/a.mjs'
src_ 0 'echo x > ../../scripts/notes.txt'
CLAUDE_PROJECT_DIR="$CLAUDE_PROJECT_DIR/" file 2 "scripts/a.js"
src_ 2 'echo x >| scripts/a.js'
src_ 2 'echo x >&scripts/a.js'
file 2 "$CLAUDE_PROJECT_DIR/.claude/worktrees/w/scripts/a.js"
src_ 0 'npx jest 2>&1 | head'

git_ 2 'git push upstream develop'
git_ 2 'git -C . push upstream develop'
git_ 2 'git push -u upstream x'
git_ 2 "bash -c 'git merge upstream/develop'"
git_ 2 'git pull --rebase upstream develop'
git_ 2 'git rebase upstream/develop'
git_ 2 'git fetch upstream && git merge FETCH_HEAD'
git_ 2 'git rebase FETCH_HEAD'
git_ 2 'git merge fetch_head'
git_ 2 'git merge refs/remotes/upstream/develop'
git_ 2 'git pull https://github.com/ever-co/ever-jobs.git develop'
git_ 2 'git pull git@github.com:ever-co/ever-jobs develop'
git_ 2 '/usr/bin/git push upstream develop'
git_ 2 'git reset --hard upstream/develop'
git_ 0 'git reset --soft HEAD~1'
git_ 0 'git fetch https://github.com/ever-co/ever-jobs.git develop'
git_ 0 'git merge-base HEAD FETCH_HEAD'
git_ 0 'git merge-base HEAD upstream/develop'
# The bare-pull rule depends on what the current branch tracks, so set it for these cases only.
branch="$(git branch --show-current)"
tracking() { # remote, expected exit, command
  GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="branch.$branch.remote" GIT_CONFIG_VALUE_0="$1" git_ "$2" "$3"
}
tracking upstream 2 'git pull'
tracking upstream 2 'cd x && git pull --ff-only'
tracking upstream 2 'git merge @{u}'
tracking upstream 2 'git merge @{U}'
tracking upstream 2 'git merge'
tracking upstream 2 'git rebase -i'
tracking origin 0 'git pull'
tracking origin 0 'git merge'
tracking origin 0 'git merge @{upstream}'
tracking origin 2 'git checkout -b port upstream/develop && git pull'
tracking origin 2 'git checkout -b port upstream/develop && git pull 2>&1'
tracking upstream 2 'git merge >/dev/null'
tracking upstream 0 'git merge --abort'
tracking upstream 0 'git rebase --continue'
tracking upstream 2 'git rebase --continue && git pull'
# Another local branch tracking upstream: the command could switch to it first.
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=branch.port.remote GIT_CONFIG_VALUE_0=upstream git_ 2 'git switch port && git pull'
git_ 2 'git push --force origin develop'
git_ 2 'git push origin develop --force-with-lease'
git_ 2 'git push -uf origin x'
git_ 2 'git push origin +develop'
git_ 0 'git fetch upstream'
git_ 0 'git log --merges upstream/develop'
git_ 0 'git diff upstream/develop...HEAD'
git_ 0 'git cherry-pick -x 6702b0bb'
git_ 0 'git push origin develop'
git_ 0 'git pull origin develop'
git_ 0 'git merge feature/x'
git_ 0 'git commit -m "docs: note the upstream review"'
git_ 0 'npm run test:scripts'

# readonly-bash.sh: an allowlist of characters, then of commands and their arguments.
ro 0 'git diff --stat'
ro 0 'git diff --cached 2>&1 | head -50'
ro 0 'git log --oneline -5 -- packages/plugins/source-x'
ro 0 'git -C packages/plugins/source-x show HEAD --stat'
ro 0 'git diff --output-indicator-new=+'
ro 0 'git status --short | wc -l'
ro 0 'ls packages/plugins/source-x/src'
ro 0 'npm run test:scripts 2>/dev/null'
ro 0 'npm run --silent lint:docs'
ro 0 'npx jest --testPathPatterns packages/plugins/source-x/ >/dev/null 2>&1'
ro 0 'mise exec node@26 -- npx jest --testPathPatterns packages/plugins/source-x/ --testPathIgnorePatterns e2e-spec'
ro 0 'NODE_OPTIONS=--max-old-space-size=4096 mise exec node@26 -- npx tsc -p tsconfig.typecheck.json --noEmit'
ro 0 'git ls-files --others --exclude-standard'
ro 0 'git -C packages/plugins/source-x log --oneline -3'
ro 2 'cd packages/plugins/source-x && git log --oneline -5 -- .'
ro 2 'cd .. && npx jest --testPathPatterns packages/plugins/source-x/'
ro 2 'git -C'
ro 2 'git -C /etc status'
ro 2 'git -C ../other log'
# Writes, network, long runs and other tools.
ro 2 'echo x > notes.txt'
ro 2 'git diff | tee out.txt'
ro 2 'sed -i s/a/b/ file.ts'
ro 2 'rm -rf dist'
ro 2 'git commit -am x'
ro 2 'git -C . checkout -- file.ts'
ro 2 'npm install left-pad'
ro 2 'npm test'
ro 2 'npx jest'
ro 2 'npm run start:dev'
ro 2 'docker compose up -d'
ro 2 'git branch -D x'
ro 2 'git worktree add ../x'
ro 2 'npx prettier --write .'
ro 2 'curl -X POST localhost:3000/api/jobs/search -d {}'
ro 2 'EVER_JOBS_E2E=1 npx jest --testPathPatterns packages/plugins/source-x/'
ro 2 'bash -c git'
ro 2 'cat a.ts'
ro 2 'grep -rn console.log packages'
ro 2 'tail -n 5 log.txt'
ro 2 'find . -delete'
ro 2 'sort -o out.txt a.txt'
# Escapes found by the reviews of 2026-12-06.
ro 2 "echo \"'\" > out.txt; echo \"'\""
ro 2 'cat <(rm -rf dist)'
ro 2 'cat =(rm x)'
ro 2 'git -c core.fsmonitor=x status'
ro 2 'git --config-env=core.pager=X log'
ro 2 'git diff "--output=x"'
ro 2 'git diff --outp=x'
ro 2 'git diff --{output,out}=x'
ro 2 'git diff --ext-d'
ro 2 'git grep -nOsh x'
ro 2 'git diff --no-index a b'
ro 2 'NODE_OPTIONS=--import=data:x npx jest --testPathPatterns packages/plugins/source-x/'
ro 2 'npx jest --testPathPatterns packages/plugins/source-x/ -u'
ro 2 'npx jest --testPathPatterns packages/plugins/source-x/ --coverage'
ro 2 'npx jest --testPathPatterns packages/plugins/source-x/ --outputFile=r.json'
ro 2 'npx jest --testPathPatterns packages/plugins/source-x/ --watchAll'
ro 2 'npx jest --testPathPatterns packages/plugins/source-x/ .'
ro 2 'npx jest . --testPathPatterns packages/plugins/source-x/'
ro 2 'npx jest --testPathPatterns packages/plugins/source-x/ --testPathPatterns packages/plugins/source-y/'
ro 2 'npx jest --testPathPatterns packages/plugins/.'
ro 2 'npm run test:scripts -- --testPathPatterns=.'
ro 2 'npx tsc -p x --noEmit --noEmit false'
ro 2 'npx tsc --noEmit @args.txt'
ro 2 'npx tsc -p x --noEmit --build'
ro 2 'echo x >&1f'
ro 2 'echo x 2>&1f'
ro 2 'head -n 5 >| out.txt'
ro 2 'ls *.ts'
ro 2 'ls $HOME'
ro 2 'mise exec python@3 -- npx jest --testPathPatterns packages/plugins/source-x/'

out="$(./after-compact.sh)"
for rule in ../rules/*.md; do
  grep -q '^paths:' "$rule" || continue
  printf '%s' "$out" | grep -q ".claude/rules/$(basename "$rule")" || { echo "FAIL after-compact.sh: $(basename "$rule") is missing"; fail=1; }
done
printf '%s' "$out" | grep -q 'packages/plugins/\*\*' || { echo "FAIL after-compact.sh: no paths printed"; fail=1; }

check check-docs.sh 0 '{"stop_hook_active":true}'

[ "$fail" = 0 ] && echo "all hook checks pass"
exit "$fail"
