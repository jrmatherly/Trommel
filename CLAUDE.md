@AGENTS.md

# Claude Code notes

`AGENTS.md` above is the rule set for every coding agent. This file adds only what is specific to Claude Code. Area rules load on their own from `.claude/rules/` when you touch matching files.

## Working mode

Sessions here are interactive. Ask when a requirement is unclear, record the answer in `docs/questions.md` when it settles a standing question, and commit only when asked.

There is nowhere to push yet. `upstream` is someone else's repository: its push URL is disabled in this clone, and pushing to it, merging it and pulling from it are denied. Pushing waits for an `origin` remote.

Upstream drives the repo with an hourly unattended run that never asks and always pushes. That procedure is kept in [`docs/runbooks/scheduled-run.md`](docs/runbooks/scheduled-run.md) and applies only to a session started for that run.

## Checks

```bash
npx tsc --project tsconfig.typecheck.json --noEmit      # typecheck everything
npm run test:scripts                                    # script tests, includes the plugin registration check
npx jest --testPathPatterns 'packages/plugins/<id>/' --testPathIgnorePatterns e2e-spec   # one plugin, without its live e2e spec
npm run test:core                                       # common, plugin, models, analytics, api
npm run lint:docs                                       # after any change under docs/ or .specify/
```

`npm run lint` has no ESLint config behind it. Do not rely on it.

## Enforced, not advised

- A hook blocks writing `.js`, `.cjs`, `.mjs`, `.jsx` and `.py` files under `apps/` and `packages/`, except in `__tests__/fixtures/`. It covers the Edit and Write tools, not a shell redirect.
- Deny rules cover the usual force-push forms and any push to, merge of or pull from `upstream`. They match command text, so they are a guard, not a boundary.
- `scripts/__tests__/plugin-registration.spec.ts` fails on an unregistered source plugin, a plugin that imports another plugin or its own HTTP client, and a `console.log` in plugin source.

## Skills and agents

- `/new-source-plugin`: add a source plugin with the repo's scaffolders.
- `/upstream-review`: review and port upstream commits. This repo is a fork; see `docs/upstream-review/deviations.md`.
- `plugin-reviewer` subagent: read-only review of a plugin change against the rules.

## House style

- File names `kebab-case.ts`, classes `PascalCase`, methods `camelCase`.
- Import order: external, then `@ever-jobs/*`, then relative.
- `async`/`await` over `.then`.
- TypeScript for scripts too (`ts-node`), never `.js` or `.py`.
