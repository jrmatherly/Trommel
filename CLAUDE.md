@AGENTS.md

# Claude Code notes

`AGENTS.md` above is the rule set for every coding agent. This file adds only what is specific to Claude Code. Area rules load on their own from `.claude/rules/` when you touch matching files.

## Working mode

Sessions here are interactive. Ask when a requirement is unclear, record the answer in `docs/questions.md` when it settles a standing question, and commit only when asked.

This fork is named Trommel. Its `origin` remote is `git@github.com:jrmatherly/Trommel.git`, and `develop` was first pushed to it on 2026-12-04. The repository is public, so a push publishes what it carries. Push only when the owner asks. `upstream` is someone else's repository: its push URL is disabled in this clone, and pushing to it, merging it and pulling from it are denied.

Upstream drives the repo with an hourly unattended run that never asks and always pushes. That procedure is kept in [`docs/runbooks/scheduled-run.md`](docs/runbooks/scheduled-run.md) and applies only to a session started for that run.

## Checks

Node is pinned in `.node-version` (26.14.0). mise reads that file when its `idiomatic_version_file_enable_tools` setting includes `node`. Install once on the host with `mise exec node@26 -- npm ci`, and prefix a command with `mise exec node@26 --` in any shell where `node -v` prints something else. Do not install inside the Docker image for development: it sets `NODE_ENV=production`, so `npm ci` there leaves out ts-node, Jest and every other dev dependency.

```bash
NODE_OPTIONS=--max-old-space-size=4096 npx tsc --project tsconfig.typecheck.json --noEmit      # typecheck everything; needs the heap set on a machine with under about 16 GB (CI, the Docker VM)
npm run test:scripts                                    # script tests, includes the plugin registration check
npx jest --testPathPatterns 'packages/plugins/<id>/' --testPathIgnorePatterns e2e-spec   # one plugin, without its live e2e spec
npm run test:core                                       # common, plugin, models, analytics, api
npm run lint:docs                                       # after any change under docs/ or .specify/
```

`npm run lint` has no ESLint config behind it. Do not rely on it.

## Enforced, not advised

- A hook blocks writing `.js`, `.cjs`, `.mjs`, `.jsx` and `.py` files under `apps/`, `packages/` and `scripts/`, except in `__tests__/fixtures/`. It covers the Edit and Write tools and the target of a shell `>`, `>>` or `tee`. A file written by a program (`cp`, `mv`, a script) is not covered.
- Deny rules and `.claude/hooks/guard-git.sh` block a force-push and any push to, merge of, pull from or rebase onto `upstream`, including through `git -C` or `bash -c`. The hook also blocks a merge or rebase of `FETCH_HEAD` and, while any local branch tracks `upstream` or the command's text contains `upstream` anywhere, a `git pull`, `git merge` or `git rebase` given only options (`--abort`, `--continue`, `--skip` and `--quit` pass) and a merge or rebase of `@{u}`; `develop` tracks `origin` and no branch tracks `upstream`, so a bare `git pull` is allowed. They read command text: a script file that runs git is not covered, and a command whose text only mentions one of these is blocked too. A push to `origin` that is not a force-push is not blocked: waiting for the owner is the rule, not a guard.
- After compaction a hook lists the path-scoped rules to re-read. A Stop hook runs `npm run lint:docs` when `docs/` or `.specify/` changed, if dependencies are installed.
- `.claude/hooks/test-hooks.sh` checks the hook scripts. Run it after changing one.
- `scripts/__tests__/plugin-registration.spec.ts` fails on an unregistered source plugin, a plugin that imports another plugin or its own HTTP client, a `console.log` in plugin source, an incomplete package layout, a `companyDomains` host claimed twice, and, for any plugin not in `scripts/__tests__/fixtures/plugin-rules-baseline.json`, a sleep or private delay, a missing service spec, or a service spec with no diagnostic assertion.

## Skills and agents

- `/new-source-plugin`: add a source plugin with the repo's scaffolders.
- `/upstream-review`: review and port upstream commits. This repo is a fork; see `docs/upstream-review/deviations.md`.
- `plugin-reviewer` subagent: read-only review of a plugin change against the rules.

## House style

- File names `kebab-case.ts`, classes `PascalCase`, methods `camelCase`.
- Import order: external, then `@ever-jobs/*`, then relative.
- `async`/`await` over `.then`.
- TypeScript for scripts too (`ts-node`), never `.js` or `.py`.
