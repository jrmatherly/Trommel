# Spec 10064 — API small fixes and Dice's `expiresAt` on by default

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10064 |
| Status       | done |
| Area         | `apps/api/src/version.ts` (new), `openapi.ts`, `health/health.controller.ts`, `cache/cache.service.ts`, `jobs/jobs.controller.ts`, `jobs/jobs.service.ts`, `jobs/jobs.resolver.ts`; `packages/plugins/source-dice/src/dice.detail.ts`; tests beside them; `.env.example`, docs |
| Last updated | 2026-12-11 |

Plan 16 P4 ([plan](../../../docs/plans/completed/2026-12-11-plan-16-after-0-13-2.md), findings F9 to F13 and F24, open points O3 and O4). Every claim below was read at `90ed2f245` on 2026-12-11.

## 1. Problem

1. **The cache outlives a deploy.** `CacheService.generateKey` hashes the search parameters only (`everjobs:<md5>`). A release that changes the output shape serves the old shape from cache for up to `cache.expirySec` (an hour by default). The API also holds its version in two literals (`openapi.ts`, the `/health` fallback).
2. **`/analyze` drops completeness.** It runs the search and returns only the analysis, so a caller cannot tell a full analysis from one cut by the deadline.
3. **A spread can throw.** `JobsService` collects a source's jobs with `allJobs.push(...jobs)`, which throws `RangeError: Maximum call stack size exceeded` past about 125,000 arguments (reproduced with 200,000).
4. **A fractional page shifts the window.** `page=1.5&page_size=10` returned rows 5 to 14; `page_size=2.9` was used as is.
5. **GraphQL keys the cache before its defaults and with no clamp.** `searchJobs` built its cache key, then applied `resultsWanted ?? 20` and `descriptionFormat ?? 'markdown'`, and never clamped `resultsWanted`. Through the schema both fields already default (`gql-types.ts`), so the default half bites only on an explicit `null` or a direct call; two values above the maximum took two cache entries for one search, and the clamp is the real fix.
6. **Dice's `expiresAt` defaults to off** although Q-160 promised to flip it. Assay v0.3.33 in production reads and keeps it, and production already sets `DICE_SEND_EXPIRES_AT=true`.

## 2. Scope

1. `apps/api/src/version.ts` exports `API_VERSION`, the one version literal in `apps/api`. `openapi.ts` and the `/health` fallback import it. `generateKey` writes `everjobs:${API_VERSION}:<md5>`, so every `CacheService` key, REST and GraphQL, carries the version; each deploy starts with one cache miss per search. `SEARCH_CACHE_ENDPOINT` stays.
2. `/analyze` returns `{ ...analysis, completeness }` from the search it ran. Additive. The DTO in `packages/models` is unchanged: `SearchCompleteness` lives in `apps/api`, so the controller's return type carries it.
3. A loop replaces the spread.
4. **O3: floor.** `page` and `page_size` pass through `Math.floor` before their clamps.
5. The resolver applies `resultsWanted ??= 20`, `descriptionFormat ??= markdown` and `clampResultsWanted`, with the REST warning when it clamps, (maximum from `search.maxResultsWanted`, as REST reads it) before the cache key.
6. **O4: flip the default, keep the setting.** `diceSendExpiresAt` returns `true` unless the value is `false`; an unreadable value is read as `true` with the warning.

**G12 (F24's condition).** Assay reported at 19:50 UTC 2026-12-11 that G12 has not been measured: no reading and no record of when its week started. Plan 16 drops the flip only if G12 reported a problem, and it has not. Assay will have home-cluster run G12's query with the ~2026-12-15 checks and report it with G13; a problem then is a follow-up. Production is unaffected either way: it already sets the variable to `true`.

## 3. Non-goals

- Cache TTL; rejecting a fractional page (O3 chose floor).
- Changing `SEARCH_CACHE_ENDPOINT` or the GraphQL endpoint key.
- Removing `DICE_SEND_EXPIRES_AT` (O4 keeps it as an off switch).

## 4. Contracts

- Cache keys change shape once; the stored values do not.
- `POST /api/jobs/analyze` gains `completeness` (the same object as an NDJSON `end` line's completeness fields and the search's).
- `page=1.5` is page 1; `page_size=2.9` is 2.
- GraphQL results are unchanged; only cache sharing improves.
- Dice sends `expiresAt` on fetched or cached detail pages unless `DICE_SEND_EXPIRES_AT=false`.

## 5. Test plan

All red first (notes): versioned and stable cache keys, and a different key under a mocked version; `release-workflow.spec.ts` reads `version.ts` and finds no version literal in `openapi.ts` or the health controller; `/analyze` carries `completeness` for a cut and a full search; 200,000 jobs from one source; fractional page and size; GraphQL keys for omitted versus default values and above-maximum versus maximum; Dice default on, `false` off, unreadable values on with a warning, and the service sending `expiresAt` when unset. Type check, `test:core`, `test:scripts`, `lint:docs`, the Dice suites.
