# Plan 7: audit follow-ups (Specs 10012 to 10014)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Written 2026-12-06. Done 2026-12-06. Phases A, C1, C2, D and E pushed at `8c0a0190` (CI run 47675671832 green; Specs 10012 and 10013 done); Phase B (Spec 10014) pushed at `86e85d04`, after Assay `v0.3.7` was deployed. Released as `v0.6.0`.

**Goal.** Close the five open items of the 2026-12-06 agent-setup audit: no outbound work for a caller who has gone, no catalogue-wide crawl from a search that names no source, no timing-dependent unit tests or silently defaulted integer settings, the agent-neutral rules where every agent reads them, and a lint that holds the plan-tick rule.

**Architecture.** Five phases, each shippable alone. Behaviour changes get a spec first (Phase A, Phase B, Phase C2). The numbers 10012 to 10014 are provisional: take each one from `npm run --silent spec:next` when its spec is written, since C2 may be written before B. Test-only, docs-only and lint-only changes land without a spec, as `731dbc54` did, subject to decision D1. Phase B crosses into Assay: Assay changes its sync first, Trommel refuses last.

**Tech stack.** NestJS 11, TypeScript, Jest, Node 26 (`mise exec node@26 --`), `class-validator`; Assay (Next.js, pnpm) for Phase B only, changed by the Assay session.

**Spec.** The 2026-12-06 agent-setup audit, which the washplant coordinator session holds outside this repository (its rows 1.3, 1.11, 2.2, 2.4, 3.2 and 3.4 are cited below by number), and the research that checked it against this code, recorded in [`docs/log.md`](../../log.md) under "Audit follow-ups researched". That log section is the in-repo record: each phase's Records step says there which row it closed. Each phase's spec is written by its first task.

## Decisions the owner makes before the phase they gate

| Id | Question | Recommendation | Gates |
|---|---|---|---|
| D1 | Do test-, docs-, lint-, CI- and agent-tooling-only changes land without a spec (`AGENTS.md` §2.2)? | Yes, recorded in `docs/log.md`; a change to `apps/` or `packages/` behaviour keeps needing a spec. Say so in §2.2 (audit row 1.11) and close the matching open row in `docs/upstream-review/deviations.md` "Undecided". About 10 of the last 13 commits before `v0.5.0` were spec-less tooling, test or docs changes. | C1, D, E |
| D2 | How does a caller ask for every source once `{}` is refused? | Every non-ATS category in `siteCategories`; no new DTO field (an unknown key is dropped by the pipe). Measured 2026-12-06 from `apps/mcp/src/source-ids.generated.ts`: all 186 `'ats'` plugins set `isAts: true`, no other plugin declares `'ats'`, none is `unknown`, so the seven categories select exactly today's default (1,775 sources, 1,664 of them `company`). This keeps Q-OOM-1's breadth for corpus builders; only the request becomes explicit. | B |
| D3 | Does `companySlug` with no other selector (all 186 ATS plugins) stay allowed? | Yes: it is how the MCP `search_jobs` `company` parameter and ATS search work today (`apps/mcp/src/tools.ts:1083`). Its cost is one start per ATS plugin with one slug, bounded by the slug; narrowing it would need the per-plugin `requiresCompanySlug` flag Q-OOM-1 describes, which is out of scope. | B5 |
| D4 | Does `/api/jobs/analyze` answer 499 to a caller that left, like `/search`? | Yes. Spec 10011 settled 499 for the search routes and never named `/analyze`, which runs the same fan-out. Assay's `analyzeJobs` client has no caller, so no consumer sees the change. | A3 |
| D5 | Plan step boxes: lint them, or drop "and in the plan" from `docs-and-specs.md`? | Lint, with plans 1 to 4 as a fixed baseline (plans 5 and 6 are fully ticked). | E |
| D6 | `.codex/AGENTS.md`: fold its pointers into the root `AGENTS.md` and remove it, or keep both? And `.codex/config.toml`? | Fold and remove `.codex/AGENTS.md`, with a deviations row: Codex reads at most one `AGENTS.md` per directory from the repository root to its working directory (Codex docs, read 2026-12-06), so that file is never loaded. `.codex/config.toml` is different: Codex loads it once the project is trusted, and it turns on live web search and six MCP servers fetched `@latest` (audit row 1.12). If nobody runs Codex here, remove it in the same separate commit; otherwise pin and trim it. | D |

**Decided (owner, 2026-12-06): all six as recommended** ([Q-153](../../questions.md)). D6 removes `.codex/config.toml` too.

Phase B also binds Assay, so its decision gets an entry in the owner's cross-repo decisions log before B5.

## Global constraints

- No request to a real job site. Never start the API, a container or a dev server to test, and never send `POST /api/jobs/search` or `/analyze`. `EVER_JOBS_E2E` is never set.
- Never a bare `npx jest`. One package: `mise exec node@26 -- npx jest --testPathPatterns '<path>' --testPathIgnorePatterns e2e-spec`. Core: `mise exec node@26 -- npm run test:core`. Scripts: `npm run test:scripts`. Types: `NODE_OPTIONS=--max-old-space-size=4096 npx tsc --project tsconfig.typecheck.json --noEmit`.
- Every task that changes `docs/` or `.specify/` ends with `npm run lint:docs`, a `docs/log.md` section, and `docs/index.md` rows for new files.
- Tests first: each behaviour step starts with a test that fails for the stated reason.
- Before each commit: `/simplify`, then `/code-review` on the diff. Commit on `develop` only when the owner asks; a push is a separate yes. Repo-relative paths only.
- Assay is never edited from this repo. Phase B sends the Assay session a brief and waits.
- A new setting goes in `.env.example` and `docs/` in the same commit. `scripts/__tests__/env-example.spec.ts` checks the form of the values there, not that a new setting is listed, so check that by hand.
- One spec file only: `mise exec node@26 -- npx jest --testPathPatterns '<path>'`. Do not append `--testPathPatterns` to `npm run test:scripts`: Jest ORs it with the script's own pattern and runs every script spec.

## Review focus

1. A caller leaves while a cached result is being probed (`fromCache`, no `trustSince`): no probe starts. Test in A2 Step 1, case 3.
2. A caller who stays still gets the 60 s liveness deadline. Combining signals must not drop the timeout. Test in A2 Step 1, case 4.
3. A `/analyze` caller who stays gets 200, and a `close` after the response finished aborts nothing. Test in A3 Step 1, case 2.
4. `{"foo":1}` is reduced to `{}` by the validation pipe and must get the same 400 as `{}`. Test in B5 Step 1, case 2.
5. `siteCategories` set to every non-ATS category selects exactly the old default set. Test in B2 Step 1.

## Landing order and dependencies

```
A (10012) ── independent ── lands first: outbound traffic for absent callers
C1 ───────── independent ── test-only
E ────────── independent, after D5
D ────────── independent, after D1 and D6
C2 (10013) ─ independent; check the cluster's values before release
B (10014) ── B1-B3b here → B4 in Assay (release + deploy) → B5 here → next release
```

No two phases edit the same file, except `docs/log.md`, `docs/index.md` and `apps/api/src/config/env-check.ts` (C2 and B5). Land C2 before B5, or rebase B5.

---

## Phase A: work after the caller has gone (Spec 10012)

### Task A1: Spec 10012

**Files:** create `.specify/specs/10012-disconnect-after-fanout/{spec.md,plan.md,tasks.md}`; modify `docs/index.md`, `docs/log.md`.

- [x] **Step 1:** Write the spec. Problem: after the fan-out, liveness probes (up to `EVER_JOBS_LIVENESS_MAX_URLS`, 100 by default, 5 at a time, 60 s batch deadline) run for a JSON or CSV caller who has gone. NDJSON checks only before the batch starts. `/api/jobs/analyze` never sees a disconnect and runs its fan-out to the deadline. Scope: these two; non-goals: the cache write, dedup, persistence, classification and legitimacy (local work; a complete cached result serves the next caller). Contract: `/analyze` answers 499 `Client Closed Request` when its caller leaves before the fan-out ends (D4). The test plan is the tests of A2 and A3.
- [x] **Step 2:** `npm run lint:docs`. Expected: passes.

### Task A2: Liveness probes stop when the caller goes

**Files:** modify `apps/api/src/jobs/jobs.controller.ts` (`applyCorpusSignals` :1043, `enrichLiveness` :1091, the JSON call :508, the NDJSON call :981); test `apps/api/src/jobs/__tests__/jobs.controller.liveness-listed.spec.ts` (its `FakeResponse` at :104, `searchWithLiveness` at :117, the `cached` option and the `jest.fn` `checkBatch`) and `apps/api/src/jobs/__tests__/jobs.controller.ndjson.spec.ts`.

**Interfaces.** Produces `applyCorpusSignals(jobs: JobPostDto[], liveness: boolean, legitimacy: boolean, trustSince?: number, signal?: AbortSignal): Promise<void>` and `enrichLiveness(jobs: JobPostDto[], trustSince?: number, signal?: AbortSignal): Promise<void>`. Consumes `disconnectSignal(res)` (`disconnect-signal.ts`, memoised per response) and `writer.signal` (`ndjson-writer.ts`).

- [x] **Step 1: Write the failing tests** in `jobs.controller.liveness-listed.spec.ts`, in a new `describe('liveness after the caller left (Spec 10012)')`:
  1. `skips every probe when the caller left after a complete fan-out`: the fan-out resolves `cancelled` unset after the response emits `close` with `writableFinished = false`; `liveness=true`. Expect `checkBatch` not called.
  2. `stops probes in flight when the caller leaves during the batch`: `checkBatch` returns a promise that settles when `getScrapeContext().signal` aborts. Emit `close` once `checkBatch` has been called. Expect the request to settle within the test's 2 000 ms timeout, and that signal's `aborted` to be `true`.
  3. `skips probes on a cache hit when the caller left during the lookup`: `cacheService.get` resolves after `close`. Expect `checkBatch` not called.
  4. `keeps the liveness deadline for a caller who stays`: no `close`. Expect the context signal passed to `checkBatch` to exist and not be aborted, and, with `EVER_JOBS_LIVENESS_DEADLINE_MS=50` and a `checkBatch` that waits for abort, to abort within 1 000 ms.
  Case 2 again for NDJSON, as the `ndjson` row of the same `it.each` (the file's harness drives NDJSON with its `FakeResponse`).
- [x] **Step 2: Run** `mise exec node@26 -- npx jest --testPathPatterns 'jobs.controller.liveness-listed|jobs.controller.ndjson' --testPathIgnorePatterns e2e-spec`. Expected: cases 1 to 3 and the NDJSON case FAIL (`checkBatch` called; test timeout); case 4 PASS.
- [x] **Step 3: Implement.** `applyCorpusSignals` returns at once when `signal?.aborted`, logging one warn line (`client left; skipping corpus signals for N jobs`). `enrichLiveness` builds the scrape-context signal from the deadline timeout and `signal`, whichever are present, with `AbortSignal.any`. The JSON call passes `disconnectSignal(res)`. The NDJSON call passes `hooks.signal`, and the `writer.isClosed` early return at :975 stays (it also skips classification).
- [x] **Step 4: Run** Step 2's command, then `mise exec node@26 -- npm run test:core`. Expected: PASS. One existing test changes: `jobs.controller.crawl.spec.ts` "0 = no deadline" now asserts a caller signal that no timer fires, instead of no signal.
- [x] **Step 5: Records.** Tick A2 in the spec's `tasks.md` and here. `docs/log.md` section. Commit: `fix(api): stop liveness probes when the caller has gone`.

### Task A3: `/analyze` stops when its caller goes

**Files:** modify `apps/api/src/jobs/jobs.controller.ts` (`analyzeJobs` :705); tests `apps/api/src/jobs/__tests__/jobs.controller.spec.ts` (the `client disconnect (Spec 10011)` describe at :1405 and the analyze tests at :541-643), `apps/api/src/jobs/__tests__/search-filters.api.spec.ts` (the mock at :56 and the `searchJobs.mock.results` read at :352), and two specs in `test:core` that reach `/analyze` over HTTP and assert on `searchJobs`: `apps/api/__tests__/integration/analyze-career-levels.integration.spec.ts:110-114` and `apps/api/__tests__/integration/caller-ca-cert.integration.spec.ts:139-143`; `docs/API_CHANGELOG.md`.

**Interfaces.** Produces `analyzeJobs(input: ScraperInputDto, res?: Response): Promise<JobAnalysisDto>`, with `@Res({ passthrough: true }) res?: Response` as on `searchJobs` (:333). Consumes `JobsService.searchJobsWithDiagnostics(input, { signal })`, which returns `cancelled: true` when the signal aborted before every source started or aborted parked scrapes (`jobs.service.ts:1197`), and `CLIENT_CLOSED_REQUEST_STATUS` (499, :113).

- [x] **Step 1: Write the failing tests** in the `client disconnect` describe, reusing its `makeRes` and `waitForAbort`:
  1. `aborts /analyze when the response closes unfinished and answers 499`: expect an `HttpException` with status 499 and `searchJobsWithDiagnostics.mock.calls[0][1].signal.aborted === true`.
  2. `does not abort /analyze when the response closes after it finished`: expect the analysis returned and the signal not aborted.
- [x] **Step 2: Run** `mise exec node@26 -- npx jest --testPathPatterns 'apps/api/src/jobs/__tests__/jobs.controller.spec' --testPathIgnorePatterns e2e-spec`. Expected: both FAIL (`searchJobsWithDiagnostics` not called).
- [x] **Step 3: Implement.** `analyzeJobs` calls `searchJobsWithDiagnostics(input, { signal: disconnectSignal(res) })`, throws `new HttpException('Client Closed Request', CLIENT_CLOSED_REQUEST_STATUS)` when `cancelled`, and analyses `result.jobs` as it analysed `found` before. Move the mocks and assertions in every file this task lists from `searchJobs` to `searchJobsWithDiagnostics` resolving `{ jobs, perSource: [] }`.
- [x] **Step 4: Run** Step 2's command, then `mise exec node@26 -- npm run test:core`. Expected: PASS, the test count up by 2 plus Task A2's.
- [x] **Step 5: Records.** `docs/API_CHANGELOG.md`: `/analyze` answers 499 to a caller that left; the request and response shapes are unchanged. The spec stays in progress until its Task 4 (push, CI green), then is set to done. `npm run lint:docs`. Commit: `feat(api): stop an analyze request when its caller goes`.

---

## Phase B: a search that names no source (Spec 10014)

### Task B1: Spec 10014, agreed with Assay

**Files:** create `.specify/specs/10014-search-needs-a-selector/{spec.md,plan.md,tasks.md}`; modify `docs/index.md`, `docs/log.md`, `docs/questions.md`.

- [x] **Step 1:** Write the spec from these measured facts. Every route reaches `JobsService.runSearch` (`jobs.service.ts:655`), which selects at :718-753: `siteType` ∪ resolved `companyDomain`, else a `companyUrl` ATS site, else all ATS for a bare `companySlug`, else every non-ATS plugin. `siteCategories` narrows only that default (:771-784). `{}` ran 1,771 scrapers in the audit. Callers that send no selector on purpose: Assay's full sync (`JOBS_SYNC_FULL_SITE_CATEGORIES` empty by default), the MCP tool `get_salary_insights` (always), `search_jobs` with no `source`, and the CLI `search` command with no `--site` (`apps/cli/src/commands/search.command.ts:195`). (Corrected in B1: `compare` sends one `siteType` per site.) Assay's keyword sync always sends categories, and its `analyzeJobs` client method has no caller. Contract: a search with no `siteType`, no resolving `companyDomain`, no `companyUrl` that names a board, no `companySlug` (D3) and no `siteCategories` is a 400. `siteCategories: []` parses to no filter (`search-input.ts:164`), so it counts as none and is a 400 too. `['ats']` with no slug is a selector and stays a 200 with no jobs, as today. All of this holds unless `EVER_JOBS_EMPTY_SEARCH=allow`. That setting accepts only `refuse` (the default) or `allow`, and it is removed one release after Assay ships its change. Every non-ATS category (D2) is how a caller asks for everything. The message names the selectors.
- [x] **Step 2:** Send the Assay session (`SendMessage`) the contract and the change Assay must make, in B4. Record its agreement in the spec, and add the cross-repo decision for the owner to log. Do not start B5 before Assay's reply.

### Task B2: Every non-ATS category is the old default

**Files:** modify `packages/models/src/enums/site-category.enum.ts` (add the export); create `scripts/__tests__/default-categories.spec.ts`.

**Interfaces.** Produces `DEFAULT_SEARCH_CATEGORIES: readonly SiteCategory[]`, which is `SITE_CATEGORIES` without `'ats'` (seven values), exported from `@ever-jobs/models`.

- [x] **Step 1: Write the failing test** `every non-ATS plugin declares a default category`. The default selection is every plugin without `isAts: true` (`jobs.service.ts:748-752`), and the category filter keeps a plugin whose `category` is in the set (:780-783). So the two selections are equal exactly when every non-ATS plugin declares a category in `DEFAULT_SEARCH_CATEGORIES`, and every `isAts: true` plugin declares `'ats'`. Read each plugin's category with `sourceRows()` (`scripts/generate-mcp-source-ids.ts:51`), and its `isAts` from the same `@SourcePlugin` block. Assert both rules, and more than 1,500 non-ATS plugins.
- [x] **Step 2: Run** it. Expected: FAIL (`DEFAULT_SEARCH_CATEGORIES` not exported).
- [x] **Step 3: Export the constant.** If the test then fails on a plugin with no category or with `'ats'` while `isAts` is false, fix that plugin's metadata in this task and list each one in the commit body.
- [x] **Step 4: Run** it, then `mise exec node@26 -- npm run test:core`. Expected: PASS.
- [x] **Step 5: Commit:** `feat(models): name the categories that mean every default source`.

### Task B3: The MCP tools name their sources

**Files:** modify `apps/mcp/src/tools.ts` (`get_salary_insights` :888-895, `search_jobs` :1075-1127) and `apps/mcp/__tests__/tools-api-contract.spec.ts` (:162, :172, :196-199 assert today's exact bodies); add a case to `scripts/__tests__/mcp-sources.spec.ts`.

**Interfaces.** The MCP image carries only `apps/mcp/src` and cannot import `@ever-jobs/models` (`mcp-sources.spec.ts:1-8`), so it keeps its own `MCP_DEFAULT_SEARCH_CATEGORIES` in `apps/mcp/src/tools.ts`, pinned to `DEFAULT_SEARCH_CATEGORIES` by the script test.

- [x] **Step 1: Write the failing tests:**
  1. The body built by `get_salary_insights`, and by `search_jobs` with no `source` and no `company`, carries the seven categories in each key style, `camel`, `snake` and `both` (`SearchRequestKeyStyle`, `tools.ts:36`). The API drops every `snake` key, so a `snake` body without `siteCategories` becomes `{}`.
  2. `search_jobs` with a `source` still sends `siteType` and no categories.
  3. In `mcp-sources.spec.ts`: `MCP_DEFAULT_SEARCH_CATEGORIES` equals `DEFAULT_SEARCH_CATEGORIES`.
- [x] **Step 2: Run** `mise exec node@26 -- npx jest --testPathPatterns 'apps/mcp/__tests__|scripts/__tests__/mcp-sources' --testPathIgnorePatterns e2e-spec`. Expected: cases 1 and 3 FAIL.
- [x] **Step 3: Implement**, and update the exact-body assertions in `tools-api-contract.spec.ts` to include the categories.
- [x] **Step 4: Run** Step 2's command. Expected: PASS. Commit: `fix(mcp): name every default category instead of sending no source`.

### Task B3b: The CLI names its sources

**Files:** modify `apps/cli/src/commands/search.command.ts` (:195); tests under `apps/cli/__tests__/`. (`compare` sends one `siteType` per site and needs no change. With `--company-slug` and no `--site`, no categories are sent: beside a bare slug they would select nothing.)

- [x] **Step 1: Write the failing test:** `search` with no `--site` calls `JobsService.searchJobs` with `siteCategories` equal to `DEFAULT_SEARCH_CATEGORIES` and no `siteType`; with `--site linkedin`, `siteType: ['linkedin']` and no categories. The same two cases for `compare` if it accepts no site.
- [x] **Step 2: Run** `mise exec node@26 -- npx jest --testPathPatterns 'apps/cli/__tests__' --testPathIgnorePatterns e2e-spec`. Expected: the no-site case FAILS.
- [x] **Step 3: Implement** in the two input builders. The CLI is in this repo and can import `@ever-jobs/models`.
- [x] **Step 4: Run** Step 2's command. Expected: PASS. Commit: `fix(cli): name every default category when no site is given`.

### Task B4: Assay sends categories (Assay session)

- [x] Assay's full sync sends `siteCategories: DEFAULT_SEARCH_CATEGORIES` (its own copy of the seven values) when `JOBS_SYNC_FULL_SITE_CATEGORIES` is empty, released and deployed to the cluster. An older Trommel accepts the field (it exists since Spec 1720), so Assay can ship first.
- [x] Confirm from the Assay session's report and the cluster's running image that this is deployed. Record both in the spec.

### Task B5: Refuse a search that names no source

**Files:** modify `apps/api/src/jobs/jobs.service.ts` (`assertSearchable` :589 and `runSearch` after :753), `apps/api/src/config/configuration.ts`, `apps/api/src/config/env-check.ts`, `.env.example`, the search docs under `docs/` that describe selection, `CLAUDE.md` "Live requests"; tests `apps/api/src/jobs/__tests__/` (a new `empty-search.spec.ts`), `apps/api/src/config/__tests__/env-check.spec.ts`.

**Interfaces.** Produces the config key `search.emptySelection: 'refuse' | 'allow'` from `EVER_JOBS_EMPTY_SEARCH`, and one private `assertSelectsSources(input, effectiveSites, companyUrlSite)` in `JobsService`, called from both `assertSearchable` and `runSearch`.

- [x] **Step 1: Write the failing tests:**
  1. `{}` → `BadRequestException` whose message names `siteType`, `companyDomain`, `companyUrl` and `siteCategories`, from both `assertSearchable` and `searchJobsWithDiagnostics`, and no scraper is called.
  2. `{"foo":1}` passed through `createGlobalValidationPipe()` first → the same 400.
  3. `{ siteCategories: DEFAULT_SEARCH_CATEGORIES }`, `{ siteType: ['linkedin'] }`, `{ companySlug: 'acme' }` and `{ siteCategories: ['ats'] }` → no exception; `{ siteCategories: [] }` → the 400.
  4. With `EVER_JOBS_EMPTY_SEARCH=allow`, `{}` → no exception.
  5. `env-check`: `EVER_JOBS_EMPTY_SEARCH=maybe` → a problem naming the two allowed values.
- [x] **Step 2: Run** the two spec files. Expected: cases 1, 2 and 5 FAIL.
- [x] **Step 3: Implement.** GraphQL, `/analyze`, NDJSON and the CLI reach `runSearch` or `assertSearchable`, so no route changes.
- [x] **Step 4: Run** them, `mise exec node@26 -- npm run test:core`, `npm run test:scripts` and the type check. Expected: PASS. Fix any existing test that relied on `{}` by giving it `siteCategories: DEFAULT_SEARCH_CATEGORIES`, not a `siteType`, so tests of the default selection (such as `jobs.service.spec.ts:427`) keep testing it.
- [x] **Step 5: Records.** `.env.example`, the search docs, `tool_manifest.json`, `docs/API_CHANGELOG.md` (breaking for a caller sending no selector), a deviations row, the live-request rule in `CLAUDE.md` and `AGENTS.md` shortened (an empty body no longer crawls). Spec status done. Commit: `feat(api): refuse a search that names no source`. A row in `docs/questions.md` for removing `allow` one release later.

---

## Phase C: timing tests and integer settings

### Task C1: Remove the two wall-clock asserts (no spec, D1)

**Files:** `packages/analytics/__tests__/analytics.spec.ts:157-165`, `packages/common/__tests__/raw-capture-scrub-order.spec.ts` (the test ending at :250).

- [x] **Step 1:** In the analytics test delete `const started = Date.now();` and the `toBeLessThan(2000)` line, and rename it `analytics: summarize does not throw RangeError on 200,000 jobs with salaries`. `Math.min(...array)` throws `RangeError` at that size on Node 26 (measured), so the remaining assertion fails on a regression.
- [x] **Step 2:** In the scrub test delete the `started` line, the `toBeLessThan(5_000)` line and its comment, and give the `it` a timeout of `30_000` with the comment `// quadratic scrubbing of these inputs takes hours; linear takes well under a second`.
- [x] **Step 3: Prove each still catches its bug.** Temporarily replace the `reduce` calls at `packages/analytics/src/analytics.service.ts:138-139` with `Math.min(...lows)` and `Math.max(...highs)`: the test FAILS with RangeError; revert. Then run both specs 3 times: PASS.
- [x] **Step 4: Records.** Log section saying audit row 3.4 is closed, with its correction (`731dbc54` fixed the GraphQL timing test, not these two). Commit: `test: assert the failures the two size tests guard, not wall-clock time`.

### Task C2: Integer settings refuse bad values at boot (Spec 10013)

**Files:** create `.specify/specs/10013-strict-integer-settings/`; modify `apps/api/src/config/env-check.ts` (`checkInt` :88), `.env.example`; test `apps/api/src/config/__tests__/env-check.spec.ts`.

**Interfaces.** Produces `checkInt(name: string, max: number, min = 1): void` in `assertEnv`.

- [x] **Step 1:** Spec 10013: the `parseInt` helper in `configuration.ts:45` turns a malformed value into the default without a word and accepts negatives and fractions (`CACHE_EXPIRY=-5` gives a negative TTL). Contract: `assertEnv` refuses at boot, with the existing message form, any value outside these ranges.

  | Setting | Range |
  |---|---|
  | `PORT` | 1 to 65535 |
  | `DEFAULT_RESULTS_WANTED` | 1 to `Number.MAX_SAFE_INTEGER` |
  | `DEFAULT_DISTANCE` | 0 to `Number.MAX_SAFE_INTEGER` |
  | `CACHE_EXPIRY` | 1 to `Number.MAX_SAFE_INTEGER` |
  | `CACHE_MAX_ITEMS` | 1 to `Number.MAX_SAFE_INTEGER` |
  | `EVER_JOBS_SEARCH_CONCURRENCY` | 1 to `MAX_SEARCH_CONCURRENCY` (512) |

  `checkInt` builds its message from `min` (today it says "from 1 to", `env-check.ts:92`). Left out on purpose: `RETRY_DEFAULT_RETRIES`, `RETRY_DEFAULT_DELAY_MS` and `RETRY_PER_SOURCE`, which `packages/common/src/http/crawl/env.ts:452-453,902-908` already validates, warning and ignoring a bad value by design, like the other crawl settings. The config key `store.maxRows` (`configuration.ts:182`) has no reader and is removed; the variable `EVER_JOBS_STORE_MAX_ROWS` stays, read directly by `packages/plugins/store-memory/src/store-memory.service.ts:82,93`.
- [x] **Step 2: Write the failing tests**, one per row: the bottom of the range passes, one below it fails, `1.5` fails, `abc` fails, and the message names the row's own bottom (`from 0 to` for `DEFAULT_DISTANCE`).
- [x] **Step 3: Run** `mise exec node@26 -- npx jest --testPathPatterns 'apps/api/src/config' --testPathIgnorePatterns e2e-spec`. Expected: the new cases FAIL.
- [x] **Step 4: Implement** with `checkInt` and its new `min` parameter; existing calls keep `min = 1` and their message text.
- [x] **Step 5: Run** Step 3's command and `test:core`. Expected: PASS.
- [x] **Step 6: Before release,** read the cluster's values for these names read-only (the home-cluster repo's Trommel HelmRelease) and confirm each passes. A value that fails stops the pod at boot.
- [x] **Step 7: Records.** Extend the deviations row on `configuration.ts` and the boot check. Spec done. Commit: `fix(api): refuse an integer setting that does not parse at boot`.

---

## Phase D: rules every agent reads (no spec, D1, D6)

**Files:** `AGENTS.md`, `CLAUDE.md`, `.codex/AGENTS.md` (removed under D6), `docs/upstream-review/deviations.md`.

- [x] **Step 1:** Add to `AGENTS.md`: a §7 line "Never run the whole Jest suite locally (`npx jest` with no path): about 1,960 plugin suites, which CI runs in shards; run `test:core`, `test:scripts` and the touched package's suites"; a new section "Live requests" carrying the `CLAUDE.md` "Live requests" bullets; and the area-rule pointers now in `.codex/AGENTS.md` (which `.claude/rules/` file to open for which paths). Update the "Last revised" line.
- [x] **Step 2:** In `CLAUDE.md`, replace those two passages with one line each pointing at `AGENTS.md`. `CLAUDE.md` imports `AGENTS.md`, so Claude Code still reads them once.
- [x] **Step 3:** Under D6, in a separate commit (`AGENTS.md` §2.9 asks for a removal in its own commit): remove `.codex/AGENTS.md` and update the deviations row that names it. Its two lines that are not rule pointers go to the root `AGENTS.md` too: following `.claude/skills/new-source-plugin` and `upstream-review` by hand (`.codex/AGENTS.md:12-13`), and keeping credentials and private MCP servers in `~/.codex/config.toml` (:14). `.codex/config.toml` stays. Commit: `chore(codex): drop .codex/AGENTS.md, which Codex does not read`.
- [x] **Step 4: Verify.** `git grep -n 'jobs/search' AGENTS.md` and `git grep -n 'whole Jest' AGENTS.md` each print a line. `wc -c AGENTS.md` stays under 32768 (Codex's default combined cap). `npm run lint:docs` and `npm run test:scripts` pass.
- [x] **Step 5: Records.** Log section saying audit row 1.3 is closed. Commit: `docs: put the live-request and test-scope rules where every agent reads them`.

---

## Phase E: plan-tick lint (no spec, D1, D5)

**Files:** `scripts/docs-lint.ts` (beside check 10, :505-520), `scripts/__tests__/docs-lint.spec.ts`, `.claude/rules/docs-and-specs.md`.

**Interfaces.** Produces `DocsLintResult.openTasksInCompletedPlans: string[]` (`path:line`), part of `result.ok`, and the constant `PLAN_TICK_BASELINE`, holding the four 2026-12-03 plan paths.

- [x] **Step 1: Write the failing tests:** a fixture plan under `docs/plans/completed/` with `- [ ]` → reported with its line; the same plan in `PLAN_TICK_BASELINE` → not reported; a plan outside `completed/` with `- [ ]` → not reported (work in progress).
- [x] **Step 2: Run** `mise exec node@26 -- npx jest --testPathPatterns 'scripts/__tests__/docs-lint'`. Expected: FAIL.
- [x] **Step 3: Implement** with `OPEN_TASK_RE` (:140) and the format check 10 uses for its message.
- [x] **Step 4: Run** Step 2's command and `npm run lint:docs` on the real tree. Expected: PASS, with nothing reported.
- [x] **Step 5: Records.** `docs-and-specs.md` lists the check with its baseline. Log section saying audit row 2.4 is closed. Commit: `chore(docs): lint completed plans for unticked steps`.

---

## Close

- [x] Every phase's spec is done and this plan is ticked; `git mv` it to `docs/plans/completed/` and repoint links (`docs-and-specs.md`).
- [x] Release: A, B5 and C2 change behaviour. `v0.6.0`, tagged on the version-bump commit once its CI run is green; the Assay and home-cluster sessions are told. A version tag is the owner's call; `docs/CI.md` "To cut a release" lists the seven version places. Tell the Assay and home-cluster sessions what changed.

Not covered: the 65 other wall-clock bounds in the suites (a baseline lint is optional and not planned), and the `{}` cost figures beyond the scraper count, which were inferred, not measured.
