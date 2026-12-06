@AGENTS.md

# Claude Code notes

`AGENTS.md` above is the rule set for every coding agent. This file adds only what is specific to Claude Code. Area rules load on their own from `.claude/rules/` when you touch matching files.

## Working mode

Sessions here are interactive. Ask when a requirement is unclear, record the answer in `docs/questions.md` when it settles a standing question, and commit only when asked.

Before reporting a task as ready to commit, review its diff (`/superpowers:requesting-code-review` or `/code-review`), apply the fixes you can confirm and re-run the checks. Report what the review found and what you changed, then wait for the owner's word to commit. A push needs its own yes.

Write repo-relative paths in tracked files, commit messages and PR text, never absolute local ones: the repository is public.

This fork is named Trommel. Its `origin` remote is `git@github.com:jrmatherly/Trommel.git`, and `develop` was first pushed to it on 2026-12-04. The repository is public, so a push publishes what it carries. Push only when the owner asks. `upstream` is someone else's repository: its push URL is disabled in this clone, and pushing to it, merging it and pulling from it are denied.

The sibling fork Assay (`../assay`, `jrmatherly/Assay`) is the reference for the release gate, the rulesets and the Actions policy, and the two match except where the owner has decided otherwise. Before changing one of those here, read Assay's (`gh api repos/jrmatherly/Assay/rulesets`, its `.github/scripts/check-release.sh`) and match it. Tell the owner about any difference you find; the owner decides and records it. Known today: Assay requires CI on `main` and `develop`, and Renovate waits 2 days there and 7 here. Do not edit Assay from here; report a defect in a shared pattern to the owner.

On the owner's machine this repo runs through a Docker stack one level up (`../docker-compose.yml`, `../env.example`). Check it read-only yourself with `docker compose config --quiet` or `--no-interpolate`: a plain `docker compose config` prints the values it substitutes from `.env`, secrets included. Agents are denied `.env` there. For a check that needs it, message the agent session working in that parent folder with the exact command and the result that settles it. Hand a check to the owner only when no agent can run it.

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

Do not run the whole Jest suite locally (a bare `npx jest`, `npm run test:sources`): about 1,960 plugin suites, which CI runs in shards. `npm test` runs `test:core`, and `jest.config.js` uses one worker only in CI and with `EVER_JOBS_E2E=1`, half the cores otherwise. Locally run the type check, `test:core`, `test:scripts` and the suites of the packages you touched. For a change that reaches every plugin (a lockfile update, `@ever-jobs/common`), say that the plugin suites are left to CI. If a wide local run is needed, pass `--maxWorkers=8` and a `--testPathPatterns` slice.

`npm run lint` has no ESLint config behind it. Do not rely on it.

Releases, the release gate and what to do with a red CI run: [`docs/CI.md`](docs/CI.md).

## Live requests

`POST /api/jobs/search` with a valid body is a real search. With no `siteType` it starts every source against live job sites, and with auth off an empty body is valid.

- To prove auth, routing or rate limiting without scraping, send a known field with a wrong value, such as `{"siteType":["not-a-site"]}`, which `@IsEnum` rejects with a 400 (after the auth and rate-limit guards, so a bad key still gets its 401). Never send an empty body or unknown keys: the global validation pipe drops unknown keys (`whitelist: true`, `forbidNonWhitelisted: false`), so `{"foo":1}` becomes `{}` and crawls every source.
- Send a real search only when the task is one plugin: name it in `siteType` and keep `resultsWanted` small, as `/new-source-plugin` does. Say in the report that you sent it.
- Put this rule in the brief of every subagent that starts the API or a container, and check each `curl` line of a script against it before the script runs.

## Enforced, not advised

- `scripts/__tests__/typescript-only.spec.ts` fails CI when a `.js`, `.cjs`, `.mjs`, `.jsx` or `.py` file is tracked under `apps/`, `packages/` or `scripts/` outside `__tests__/fixtures/`. A hook gives the early warning: it blocks writing those files there. It covers the Edit and Write tools and the target of a shell `>`, `>>` or `tee`. A file written by a program (`cp`, `mv`, a script) is not covered, nor a relative redirect after a `cd`. A relative path is read from the project root, with `..` resolved; one that starts by climbing (`../`) and names `apps/`, `packages/` or `scripts/` is refused, since the shell may sit in a subfolder.
- The CI job "Fork history" (`.github/scripts/fork-history.sh`, as in Assay) fetches upstream's branch read-only and fails when HEAD meets it past the watermark's `forkPointSha`, whatever spelling brought the merge in. Merge commits of our own branches are fine. That is the enforcer; the hook below is the early warning.
- Deny rules and `.claude/hooks/guard-git.sh` block a force-push and any push to, merge of, pull from, rebase onto or reset to `upstream`, by name, by `refs/remotes/upstream/…` or by its GitHub URL, including through `git -C`, `bash -c` or a path to `git`. Not seen: a remote name held in a shell variable, and moving a branch with `git branch -f`, `switch -C`, `checkout -B` or `update-ref`; those are left to the spec and to the force-push ruleset. The hook also blocks a merge or rebase of `FETCH_HEAD` and, while any local branch tracks `upstream` or the command's text contains `upstream` anywhere, a `git pull`, `git merge` or `git rebase` given only options (`--abort`, `--continue`, `--skip` and `--quit` pass) and a merge or rebase of `@{u}`; `develop` tracks `origin` and no branch tracks `upstream`, so a bare `git pull` is allowed. They read command text: a script file that runs git is not covered, and a command whose text only mentions one of these is blocked too. A push to `origin` that is not a force-push is not blocked: waiting for the owner is the rule, not a guard.
- After compaction a hook lists the path-scoped rules to re-read. A Stop hook runs `npm run lint:docs` when `docs/` or `.specify/` changed, if dependencies are installed.
- `.claude/hooks/test-hooks.sh` checks the hook scripts; `scripts/__tests__/claude-hooks.spec.ts` runs it in `test:scripts`, so CI fails when a hook stops blocking. Add a case there when you change a hook.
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
