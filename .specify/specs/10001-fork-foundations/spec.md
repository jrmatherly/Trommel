# Spec 10001 — Fork foundations

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10001 |
| Status       | done |
| Area         | Fork tooling |
| Last updated | 2026-12-03 |

## 1. Problem

Findings from the [audit register](../../../docs/plans/completed/2026-12-03-audit-findings.md):

- **FND-1.** The fork has no row in `.specify/ranges.json`, so `npm run spec:next` cannot mint a number and no spec can be written here.
- **FND-2.** Dependencies were not installed on the host and no file pins the Node version for host work, so no check could run outside the container.
- **FND-3.** The type check over `tsconfig.typecheck.json` runs out of memory (exit 134) where Node's default heap is about 2 GB, as in the 9 GB container the register used. It passes on a host whose default is about 4 GB.
- **FND-5.** Nothing says how a fix that starts in the fork, rather than a port from upstream, is recorded.

## 2. Scope

1. The band (10000 to 19999) and its `repo` value, confirmed 2026-12-03.
2. `node_modules` on the host, built with Node 26.14.0.
3. The band row in `.specify/ranges.json`, this spec folder, and a working `npm run spec:next`.
4. Node pinned for the repo in `.node-version`, with the install documented in `CLAUDE.md`.
5. The type check runs with a 4 GB heap everywhere it is named.
6. The Stop hook is shown to block a failing docs lint.
7. "A fix that starts here" is written down in the `upstream-review` skill.
8. A baseline table of every check in `notes.md`.

## 3. Non-goals

- FND-4, the Node bump in `Dockerfile`, `.deploy/mcp/Dockerfile` and `ci.yml` (plan 3).
- A test that fails when `.node-version` and the Dockerfile's Node tag disagree (plan 3).
- `actions/setup-node` reading `node-version-file: .node-version`.
- Creating the `origin` remote.
- The other four "Undecided" rows in `docs/upstream-review/deviations.md`.
- `README.md:1351`, which type-checks with `tsconfig.base.json` (DOC-5, plan 4).

## 4. Contracts

- **Band row** in `.specify/ranges.json`: `{ "fork": "jrmatherly", "repo": "jrmatherly/ever-jobs", "start": 10000, "end": 19999 }`. Until an `origin` exists, `SPEC_FORK_REPO=jrmatherly/ever-jobs` selects it.
  - 2026-12-03, after this spec was done: the owner named the fork Trommel and added `origin` (`jrmatherly/Trommel`). The row's `repo` is now `jrmatherly/Trommel`, and `npm run --silent spec:next` finds it with no variable set.
- **`.node-version`** holds the single line `26.14.0`.
- **Type check:** `NODE_OPTIONS=--max-old-space-size=4096 mise exec node@26 -- npx tsc --project tsconfig.typecheck.json --noEmit`.
- **A fork-only fix** gets one row in `docs/upstream-review/deviations.md`, no commit trailer, no marker comment in the changed file, and a `docs/log.md` entry with `npm run lint:docs`.

## 5. Test plan

- Task 1: `ts-node`, `jest` and `tsc` exist in `node_modules/.bin`, and `git status` is unchanged by the install.
- Task 2: `npm run lint:docs` fails on the band check before the row exists and passes after. `SPEC_FORK_REPO=jrmatherly/ever-jobs npm run --silent spec:next` prints `10002`; without the variable it exits 1. The `spec-ranges` Jest suite passes.
- Task 3: `node -v` in the repo prints `v26.14.0` with no `mise exec`.
- Task 4: the type check exits 0 with 4096. At the default heap it exits 134 in the 9 GB container and 0 on an 18 GB host.
- Task 5: `.claude/hooks/check-docs.sh` exits 2 on a broken link and 0 once it is fixed; `.claude/hooks/test-hooks.sh` passes.
- Task 6: `upstream-review.sh --diverged` lists `.specify/ranges.json` and `.github/workflows/ci.yml`.
- Task 7: each check run once and recorded in `notes.md`.
