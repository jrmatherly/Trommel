# Spec 10056 — delete startupjobs, elixirjobs and larajobs

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10056 |
| Status       | done |
| Area         | the three plugin packages, the registration files, `apps/cli`, `apps/api` and `apps/mcp` tests, `packages/plugins/merge-default`, `packages/plugin` (`RETIREMENTS`, `SOURCE_MARKETS`), README |
| Last updated | 2026-12-10 |

Plan 13 Phase 1 ([plan](../../../docs/plans/completed/2026-12-10-plan-13-after-0-12-0.md)), decisions A1 and A2; Q-167, Q-168 and Q-169. It follows [Spec 10049](../10049-delete-q163-boards/spec.md), which deleted the seven Q-163 boards the same way. Line references are **read** at `45ccca15e`.

## 1. Problem

0.12.0 retired three boards with removal target 0.13.0: startupjobs ([Spec 10052](../10052-retire-startupjobs-glassdoor-warn/spec.md), Q-167: both endpoints answer a Cloudflare challenge), elixirjobs ([Spec 10054](../10054-retire-elixirjobs/spec.md), Q-168: its feed answered 500 on every production search of 2026-12-09) and larajobs ([Spec 10055](../10055-retire-larajobs/spec.md), Q-169: its feed is gone and its MCP replacement is for personal use only). None came back. Their code, `Site` values and registrations are dead weight.

## 2. The three boards and where each goes from

| Board | `Site` | Package | Other places |
| --- | --- | --- | --- |
| startupjobs | `STARTUPJOBS` | `source-startupjobs` | `SOURCE_MARKETS` (global); `scrape-aware-logger.spec.ts` used it as a site string and its service as a logger context |
| elixirjobs | `ELIXIRJOBS` | `source-elixirjobs` | two lines in the plugin-rules baseline |
| larajobs | `LARAJOBS` | `source-larajobs` | two lines in the plugin-rules baseline; `docs/CRAWL_POLICY.md` names it in the robots.txt list |

For every board: the package (`git rm`); its `Site` value (`packages/models/src/enums/site.enum.ts`); its lines in `packages/plugins/index.ts`, `tsconfig.base.json` and `jest.config.js`; its import and module in `apps/cli/src/cli.module.ts`; its entry in `packages/plugins/merge-default/src/site-category-defaults.ts`; its `RETIREMENTS` entry; its lines in `scripts/__tests__/fixtures/plugin-rules-baseline.json`; its `jest.mock` in `apps/api/src/jobs/__tests__/jobs.service.spec.ts`; the README's "Retired sources" paragraph, which moves to the past tense as Spec 10049's did. None of the three has a key in `.env.example`.

Already done by Specs 10052, 10054 and 10055, so nothing to remove: `tool_manifest.json`, the MCP server's source list and generated ids, and the README tables. `npm run generate:mcp-sources` is rerun to prove the generated list is unchanged; `apps/mcp/__tests__/tools-list-sources.spec.ts` keeps its count (141) and only its comment changes.

## 3. Decisions

### 3.1 `RETIREMENTS` is empty again

`RETIREMENTS` becomes `{}`, with the comment Spec 10049 left: empty until the next retirement. The retired path stays tested through `setRetirementsForTesting` and Spec 10049's `Q-999` fixture, so no seam changes. `retired-sources.spec.ts` goes back to pinning `RETIREMENTS` to `{}` and `RETIRED_SOURCES` to `[]`.

### 3.2 The logger test uses a live board

`apps/api/src/logging/__tests__/scrape-aware-logger.spec.ts` used `'startupjobs'` as the scrape context's site and `StartupJobsService` as the plugin logger's context. Both move to himalayas (`'himalayas'`, `HimalayasService`), so the test names no deleted board. The test only needs a site string and a logger name; the assertions are unchanged.

### 3.3 The MCP retired-id item closes (A2)

The 0.12.0 review (log run 77) deferred "an MCP caller naming a retired id gets the MCP's own error, not the API's `retired` row" until 0.13.0 deletes the boards. The premise was wrong: the MCP does not check a source id. `search_jobs` passes `source` to the API as `siteType` (`apps/mcp/src/tools.ts`, `requestedSites`); `search_remote_jobs` passes it only when it is a remote board, which none of the three was, and otherwise searches every remote board (`searchRemoteJobs`, pinned by `tools-api-contract.spec.ts`); and only `list_sources` reads the generated id list, which has omitted the three since 0.12.0. So in 0.12.0 an MCP search naming one got the API's `not_registered` row, which the MCP drops: no jobs and no error. After this spec the API answers 400 and an MCP `search_jobs` call fails with `Search failed: Request failed with status code 400`. That is the intended end (the caller learns the source is gone), so the item closes with no code. Passing the API's 400 detail through `describeRequestError` would name the bad field; it is not needed here.

### 3.4 What stays

- History: specs, plans, `docs/log.md`, `docs/questions.md` (each of Q-167, Q-168 and Q-169 gets a **Done** line), `CHANGELOG.md`, `docs/API_CHANGELOG.md`, `docs/UPGRADE_GUIDE.md`, `docs/upstream-review/`.
- `docs/CRAWL_POLICY.md`'s larajobs mention in the robots.txt list, which gains "deleted in 0.13.0".
- `docs/PRD_NEW_JOB_SOURCES.md` and `docs/ROADMAP.md`: the phase lists that added the boards.
- `source-berlinstartupjobs`, a different board whose name contains `startupjobs`.

### 3.5 Compatibility

Removing the `Site` values is breaking for a REST or GraphQL client that names one: a 400 from `@IsEnum` (REST) or an enum error (GraphQL) instead of a `not_registered` row `retired (Q-…)`. Assay's `SiteEnum` (`assay/packages/jobs-api/src/types.ts`) names none of the three (checked 2026-12-10), so Assay needs no change. An `EVER_JOBS_DISABLED_SOURCES` entry naming one now logs an unknown site at startup, as the 0.12.0 notes warned.

## 4. Test plan

Shown failing at `45ccca15e` first: `ScraperInputDto` validation rejects `siteType` naming each of the three (`deleted-sources.spec.ts`), and `RETIREMENTS` is `{}` (`retired-sources.spec.ts`). Then `packages/plugin`'s suites, the `apps/api` jobs and logging suites, the MCP tests, `merge-default`, type check, `test:core`, `test:scripts`, `lint:docs`, `generate:mcp-sources` with no diff, and a case-insensitive search that finds only the mentions §3.4 keeps. The other plugin suites are left to CI: `Site` changes, and the type check covers every importer.

## 5. Records

`docs/API_CHANGELOG.md` `[Unreleased]` (breaking) and `docs/UPGRADE_GUIDE.md` 0.13.0; Q-167, Q-168 and Q-169 marked done; the `RETIREMENTS` deviations row and a row for the deleted upstream plugins; `docs/CRAWL_POLICY.md`; `docs/index.md`, `docs/log.md`; the plan's Phase 1 Steps 1 to 3.
