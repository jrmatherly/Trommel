# Spec 10004: docs and rule checks

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10004 |
| Status       | done |
| Last updated | 2026-12-04 |
| Plan         | [docs/plans/completed/2026-12-03-plan-4-docs-rule-checks.md](../../../docs/plans/completed/2026-12-03-plan-4-docs-rule-checks.md) |

## 1. Problem

Findings from the [audit register](../../../docs/plans/completed/2026-12-03-audit-findings.md):

- **DOC-1.** `CONTRIBUTING.md` and the README's contributing section describe a procedure that fails the repo's checks: `packages/source-<name>/`, a `scraperMap` that does not exist, no `@SourcePlugin`, camelCase file names, a "rate-delay".
- **DOC-2.** Docs say "160+" sources and `tool_manifest.json` says "65+". The `Site` enum has 1,961.
- **DOC-3.** `tool_manifest.json` lists 65 sites and one endpoint, and lacks 16 input fields (its docs link was `/api/docs` until plan 3 pointed it at `/docs`) and the pagination and dedup output fields.
- **DOC-4.** The rule files repeat false upstream claims: Zod-validated models, `export-*`, `ai-classifier` and `store-postgres` plugins, a `getCacheTTL()`, a 5-minute cache TTL, and 3 s connect and 12 s total timeouts. The code defaults the cache TTL to 3,600 s and uses a 60 s timeout with no connect timeout.
- **DOC-5.** `AGENTS.md` names a `health/` directory that is a file and a `docs/specs/` directory that does not exist. The README names `npm run start:prod`, and typechecks with `tsconfig.base.json` (its Node 18 line was corrected by plan 3).
- **RULE-1.** Source plugins pause with `randomSleep`, `setTimeout(resolve` and private `delay()` helpers on top of the crawl limiter, and no test stops a new one.
- **RULE-2.** Many source plugins have no `__tests__/*.service.spec.ts`, and many specs never assert a diagnostic, and no test stops a new one.
- **RULE-4.** No test fails on a duplicate `companyDomains` host.
- **RULE-5.** `source-exa` and `source-upwork` have no `tsconfig.json`.

## 2. Scope

Tasks 2 to 8 of [the plan](../../../docs/plans/completed/2026-12-03-plan-4-docs-rule-checks.md), after this spec folder (Task 1):

2. A package layout check in `scripts/__tests__/plugin-registration.spec.ts`, and the two missing `tsconfig.json` files (RULE-5).
3. A duplicate `companyDomains` host check (RULE-4).
4. A pacing check against a shrinking baseline (RULE-1).
5. A service spec check and a diagnostic assertion check, against the same baseline (RULE-2).
6. The rule files and `AGENTS.md` corrected, and the new checks named in them (DOC-4, DOC-5).
7. `CONTRIBUTING.md`, the README and five docs with stale counts corrected, and a count floor test (DOC-1, DOC-2, DOC-5).
8. `tool_manifest.json` corrected by hand, and a drift test (DOC-3).

## 3. Non-goals

- **RULE-3.** About 260 plugins set a browser User-Agent the client replaces (258 in the register). Removing it edits that many upstream files.
- **RULE-6.** No linter. It needs its own spec.
- Changing the HTTP timeout. The owner keeps 60 s for now.
- Fixing any baselined plugin. The baseline makes the debt visible and stops it growing.

## 4. Contracts

The baseline file is `scripts/__tests__/fixtures/plugin-rules-baseline.json`: one JSON object with the keys `pacing`, `noServiceSpec` and `noDiagnostic`, each a sorted array of plugin ids, written with `JSON.stringify(value, null, 2) + '\n'`. A missing file or key reads as an empty list. `UPDATE_PLUGIN_RULES_BASELINE=1` rewrites it: a missing key gets the current offenders, an existing key keeps only ids that still offend. Update mode never grows a list.

The four rule tests, in `scripts/__tests__/plugin-registration.spec.ts`:

- Task 2: `has package.json, tsconfig.json and src/index.ts in the documented shape`.
- Task 3: `never claims one host from two plugins`.
- Task 4: `no sleep, private delay or fixed browser wait in plugin source: no new offender`, and its `the baseline lists no plugin that has stopped offending` pair. It matches `sleep(` and `randomSleep` (not `time.sleep(` or `runtime.sleep(`), any `setTimeout(` and `.waitForTimeout(`.
- Task 5: `every source plugin has __tests__/*.service.spec.ts` and `every service spec asserts on a diagnostic`, each with the same two baseline tests.

Two doc tests:

- Task 7: `documents a source count the tree still meets`, in `scripts/__tests__/plugin-registration.spec.ts`.
- Task 8: the `tool_manifest.json drift` suite in `scripts/__tests__/tool-manifest.spec.ts`: `advertises every ScraperInputDto field except the server-only ones`, `lists only sites that exist in the Site enum`, `lists exactly the routes the API controllers declare`, `does not state a stale source count or the old docs path` and `advertises the pagination and dedup output fields`.

## 5. Test plan

- Tasks 2 to 5: `mise exec node@26 -- npx jest --testPathPatterns scripts/__tests__/plugin-registration`, failing first as each task describes. Tasks 4 and 5 regenerate the baseline with `UPDATE_PLUGIN_RULES_BASELINE=1 mise exec node@26 -- npx jest --testPathPatterns scripts/__tests__/plugin-registration`.
- Task 2: `NODE_OPTIONS=--max-old-space-size=4096 mise exec node@26 -- npx tsc --project tsconfig.typecheck.json --noEmit`, and `mise exec node@26 -- npx tsc -p packages/plugins/source-exa/tsconfig.json --noEmit` and the same for `source-upwork`.
- Tasks 6 and 7: `mise exec node@26 -- npm run lint:docs`. Task 7 also runs the Task 2 jest command for the count floor test.
- Task 8: `mise exec node@26 -- npx jest --testPathPatterns 'tool-manifest'`.
- Every task: `mise exec node@26 -- npm run test:scripts`, with its wall time recorded.
