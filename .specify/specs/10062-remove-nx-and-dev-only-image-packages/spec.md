# Spec 10062 — Remove nx, ESLint and `@types/uuid`; keep the Prisma CLI out of the API image

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10062 |
| Status       | done |
| Area         | `package.json`, `package-lock.json`, `nx.json`, `apps/api/project.json`, `apps/cli/project.json`, `Dockerfile`, `.deploy/mcp/Dockerfile`, `.gitignore`, `.dockerignore`, `Makefile`, `.serena/project.yml`, `README.md`, `docs/REPO_LAYOUT.md`, `AGENTS.md`, `CLAUDE.md`, `.agents/skills/ever-jobs/SKILL.md`, `docs/upstream-review/deviations.md`; new `scripts/__tests__/build-tooling.spec.ts` |
| Last updated | 2026-12-11 |

Plan 16 P2 ([plan](../../../docs/plans/completed/2026-12-11-plan-16-after-0-13-2.md), findings F5 to F7, owner decisions D3 and D6, O1 settled 2026-12-11). Every claim below was read at `d0dfae454` on 2026-12-11 unless it names another source.

## 1. Problem

- **nx 19.8.14 is unsupported and carries open Dependabot alerts** (#7 and #6 high, #5 and #2 medium, per the plan's audit). It does nothing nest and npm cannot: every target in `apps/api/project.json` and `apps/cli/project.json` is `nx:run-commands` running `npx nest build|start <app>`, and nx infers a third project, `@ever-jobs/mcp`, from the `apps/*` workspace, whose `build` is `apps/mcp/package.json`'s `tsc`. So `npm run build` built mcp, api and cli. CI (`ci.yml`) and the API image (`Dockerfile:54`) already call `npx nest build` directly. nx is the only parent of `@yarnpkg/parsers@3.0.0-rc.46` and `front-matter` (`npm ls`), and three `overrides` entries exist only for it: `nx > minimatch`, `@yarnpkg/parsers@3.0.0-rc.46 > js-yaml` and `front-matter > js-yaml`.
- **ESLint is installed with no configuration.** `eslint` and `@typescript-eslint/*` are dev dependencies, and `npm run lint` runs nx's lint target, which no project defines. Three agent docs already warn that it checks nothing.
- **`@types/uuid` is unused**: uuid 13 ships its own types.
- **The API image carries the Prisma CLI.** `Dockerfile:58` prunes with `--omit=dev` only. `prisma`, `@prisma/config`, `@prisma/engines`, `effect` and `deepmerge-ts` are `devOptional` in the lockfile, so they stay in the runtime image. That carries two high advisories into it: GHSA-7589-6fvf-x4pw (effect, fixed in 3.22.1) and GHSA-ggr8-5vv4-36mx (deepmerge-ts, fixed in 8.0.0). `@prisma/config@6.19.3` pins effect 3.21.0 and deepmerge-ts 7.1.5 exactly, and no stable Prisma fixes both (plan 16 O1). The CLI runs only at build (`Dockerfile:50`, `prisma generate`) and in `store:postgres:migrate`. The MCP image already prunes with `--omit=optional`.

## 2. Scope

1. `package.json` scripts: `build` becomes `nest build && nest build cli && npm run build -w @ever-jobs/mcp` (the same three apps nx built); `start:dev` becomes `nest start api --watch`; `lint` is deleted.
2. Delete `nx.json`, `apps/api/project.json` and `apps/cli/project.json`.
3. Remove the dev dependencies `nx`, `eslint`, `@typescript-eslint/eslint-plugin`, `@typescript-eslint/parser` and `@types/uuid`. `ts-loader` stays (`nest-cli.json` sets `webpack: true`).
4. Remove the overrides only nx reaches: `nx`, `@yarnpkg/parsers@3.0.0-rc.46` and `front-matter`. The `glob`, `minimatch@^10.0.0` and every other override stay.
5. Regenerate `package-lock.json` with `npm install --package-lock-only`, then `npm ci`. Prisma stays at 6.19.3.
6. `Dockerfile:58` becomes `npm prune --omit=dev --omit=optional --workspaces=false`.
7. Text: `.gitignore`, `.dockerignore` and `make clean` keep `.nx`, a departure from plan 16 P2: existing clones still hold an nx cache folder (this one does), which would otherwise show as untracked and enter the Docker build context. The MCP Dockerfile comment and `.serena/project.yml` drop nx; `README.md` (tree and the production start line) and `docs/REPO_LAYOUT.md` drop `nx.json`; `AGENTS.md`, `CLAUDE.md` and `.agents/skills/ever-jobs/SKILL.md` say `npm run lint` is gone.
8. `docs/upstream-review/deviations.md`: a row for the removal and the prune.
9. The log entry records both advisories as accepted dev-only residue (O1).

## 3. Non-goals

- A Prisma major, or an override for `effect` or `deepmerge-ts` (O1 chose none).
- Any lint setup.
- The `glob` and `minimatch@^10.0.0` overrides: `glob` 13 needs minimatch 10.2.5 whatever nx does.
- The MCP image (its prune already has `--omit=optional`).

## 4. Contracts

- `npm run build` writes `dist/apps/api/main.js`, `dist/apps/cli/main.js` and `apps/mcp/dist/index.js`, as the nx build did.
- `npm run lint` no longer exists.
- The API image holds no `node_modules/prisma`, `node_modules/effect` or `node_modules/deepmerge-ts`. `@prisma/client` and its generated client stay, so `EVER_JOBS_STORE=postgres` still works.
- No API, MCP or plugin behavior changes.

## 5. Test plan

- `scripts/__tests__/build-tooling.spec.ts`: no nx (files, dependency, override, lock entry, script); `build` and `start:dev` call nest and `lint` is gone; no ESLint packages or `@types/uuid`, and `ts-loader` stays; `Dockerfile` prunes `--omit=dev --omit=optional --workspaces=false`. All four fail at `d0dfae454`.
- `npm run build` writes both entry files; `prisma-versions.spec.ts` passes.
- Image checks (plan 16 P2 Step 5): `trommel-api:before` (`d0dfae454`) against `trommel-api:p2`. In `p2`, the three CLI packages are gone, `new PrismaClient()` constructs, the default store answers `/health` 200, and `EVER_JOBS_STORE=postgres` with an unreachable database fails on the connection, not `Cannot find module`. Every package directory that leaves the image is `devOptional` in the lockfile. Record the list and both sizes.
- Type check, `test:core`, `test:scripts`, `lint:docs`. The plugin suites are left to CI, because the lockfile changes.

## 6. Risks

- **`--omit=optional` removes something the API loads at run time.** It drops `optional` packages too, not only `devOptional` ones. The image checks above compare the removed set with the lockfile's `devOptional` set.
- **A deployment runs `prisma migrate` inside the API image.** Home-cluster checked on 2026-12-11 at 19:00 UTC: no manifest, Job, initContainer, hook or script in it runs the Prisma CLI or `store:postgres:migrate` in trommel-api; the trommel namespace has only the two Deployments with default entrypoints; `EVER_JOBS_STORE` is unset. The upgrade guide says that a Postgres-store migration runs from the builder stage or a checkout.
- **The lockfile moves versions.** `npm install --package-lock-only` may move hoisting; any version that changes is listed in the log entry.
