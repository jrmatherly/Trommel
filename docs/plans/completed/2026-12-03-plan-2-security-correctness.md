# Security and Correctness Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. The owner chose subagent-driven execution on 2026-12-03. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the nineteen security and correctness defects (SEC-1 to SEC-19) that the 2026-12-03 audit found in the API, the shared HTTP client, the MCP server and a few plugins.

**Architecture:** Each fix lives in a new fork-only file where it can, and the upstream file gains one call or one changed line. Every changed upstream file gets a row in the deviations table. Every fix starts from a failing test that lives in the repo.

**Tech Stack:** NestJS 11, Apollo Server 5, `graphql` 16, axios, class-validator, express 4 (MCP), `tldts` 7 (already a dependency), Jest, supertest.

**Spec:** `.specify/specs/10002-security-correctness/` (Task 1 creates it). Evidence: [the findings register](../2026-12-03-audit-findings.md). Deviations: [deviations.md](../../upstream-review/deviations.md).

## What changes, in landing order

The Review Focus list names inputs from legitimate callers that the fixes could break. Each has a test in the task named. Plan 1 (spec band 10000 to 19999, Node 26 through mise, `node_modules`) must land first. The landing order is plan 1, this plan, plan 3, plan 4. Plan 3 depends on this plan in three places. Plan 3 Task 6 (image defaults) needs Task 3 here. Plan 3 Task 7 (MCP image) follows Task 4 here and must land with it or right after. Plan 3 Task 6's step for `/docs` follows Task 13 here. Plan 4 Tasks 4 and 5 share a baseline file with Task 14 (see that task). Nothing is committed until the owner approves this plan. Then each task ends in one commit on `develop`.

| Task | Finding | Depends on | Upstream files it edits |
| --- | --- | --- | --- |
| 1 Spec folder | all | plan 1 | `docs/index.md`, `docs/log.md` |
| 2 Dedup keeps rejected jobs | SEC-1 | 1 | `apps/api/src/jobs/jobs.aggregator.ts` |
| 3 Auth fails closed | SEC-2, SEC-13 | 1 | `apps/api/src/auth/api-key.guard.ts`, `apps/api/src/main.ts` |
| 4 MCP HTTP guard | SEC-3 | 1 | `apps/mcp/src/index.ts` |
| 5 Caller overrides default `stricter` | SEC-10 | 1 | `packages/common/src/http/crawl/env.ts`, `apps/cli/src/main.ts`, two docs |
| 6 Response size cap | SEC-8 | 1 | `packages/common/src/http/http-client.ts` |
| 7 Concurrent search limit | SEC-9 | 1 | `apps/api/src/jobs/jobs.service.ts` |
| 8 `caCert` loads a CA | SEC-4 | 6 (same file) | `http-client.ts`, `crawl/egress-guard.ts`, the CLI search command |
| 9 Error bodies | SEC-5 | 1 | `apps/api/src/filters/http-exception.filter.ts`, `jobs.controller.ts` |
| 10 DTO bounds | SEC-6 | 1 | `packages/models/src/dtos/scraper-input.dto.ts`, `apps/api/src/jobs/gql-types.ts` |
| 11 GraphQL search cap | SEC-7 | 1 | `apps/api/src/app.module.ts` |
| 12 Egress guard names and ranges | SEC-14 | 8 (same file) | `packages/common/src/http/crawl/egress-guard.ts` |
| 13 API lows | SEC-11, SEC-12, SEC-17 | 3, 9, 11 (same files) | `apps/api/src/main.ts`, `jobs.controller.ts` |
| 14 Package and plugin lows | SEC-15, SEC-16, SEC-18, SEC-19 | 1 | the CLI, `packages/analytics`, seven plugin services |

Tasks 2 to 7 are ordered by harm and by how sure the evidence is. Tasks 6 and 7 fix findings nobody has run, so each starts with a test that must fail for the stated reason. If that test passes on the untouched tree, stop the task and report it.

## Global Constraints

- Every command runs as `mise exec node@26 -- <command>`. Type check: `NODE_OPTIONS=--max-old-space-size=4096 mise exec node@26 -- npx tsc --project tsconfig.typecheck.json --noEmit`.
- One test file: `mise exec node@26 -- npx jest --testPathPatterns '<path>' --testPathIgnorePatterns e2e-spec`. Never run a `*.e2e-spec.ts`. Never send a request to a real job site. A live check uses a route that runs no search.
- This plan does not edit `package.json`, the lockfile, any Dockerfile, `.env.example` or `docker-compose.yml`. It adds no package.
- TypeScript only. Kebab-case file names. Import order is external, then `@ever-jobs/*`, then relative. `async`/`await`.
- `jobs.controller.ts` and `jobs.service.ts` change upstream most often. This plan changes 2 lines in the controller and 1 line in the service. Do not add more there.
- "Run" in a task means the task's test file, then `npm run test:core`, then the type check, and `npm run lint:docs` after a docs change.
- Each task that edits an upstream file adds its row from "Deviation rows" to `docs/upstream-review/deviations.md` and a `###` entry under the day's header in `docs/log.md`.
- A commit message that names the read-only remote or a word the git hook blocks is written to a file and passed with `git commit -F`.

## Review Focus

1. A job that truly has no company (CareerJet builds `companyName: null`). It is returned once with its own `dedupKey`, and two such jobs with the same title stay two jobs. Task 2.
2. An operator who runs with auth off on purpose (`ENABLE_API_KEY_AUTH` unset, with or without `API_KEYS`). Every route answers without a key and boot logs no error. Task 3.
3. A large valid board response. A body under 64 MiB passes, and a plugin's own per-request `maxContentLength` still wins over the default. Task 6.
4. A GraphQL client that batches two `searchJobs` fields in one operation. Both run. Tasks 7 and 11.
5. ever-hust's sync, which calls `POST /api/jobs/search` as JSON and as NDJSON with an API key. Integer `offset` and `resultsWanted` still pass (Task 10). The NDJSON error line keeps `type: "error"` and a string `message` (Task 9). One search at a time never gets a 503 (Task 7). The sync sends no `crawl` and no `proxies`, so the `stricter` default does not change it (Task 5).
6. A CLI operator who passes `--proxy` or `--user-agent`. The CLI is the operator, so it keeps `any`. Task 5.
7. An in-cluster MCP client that calls `http://<service-name>:3002/mcp`. It gets 403 until `MCP_ALLOWED_HOSTS` names the service. This is intended and goes in the MCP README. Task 4.
8. A public host on an uncommon suffix (`boards.greenhouse.io`, `example.co.uk`, `careers.google`). It still passes the egress guard. Task 12.

### Task 1: Spec folder 10002

**Files:**
- Create: `.specify/specs/10002-security-correctness/spec.md`, `plan.md`, `tasks.md`
- Modify: `docs/index.md`, `docs/log.md`

- [ ] **Step 1:** Write `spec.md` with an H1 and, within 40 lines, a metadata table (Spec ID 10002, Status, Last updated). Sections: problem (one line per SEC id from the register), scope, non-goals ("Not in this plan"), contracts (the variables in "Needs from plan 3" and the response changes of Tasks 2, 3, 7 and 9), test plan (each task's test file).
- [ ] **Step 2:** Write `plan.md` with an H1, the same table and one paragraph that points at `docs/plans/2026-12-03-plan-2-security-correctness.md`. Write `tasks.md` with one checkbox per task here.
- [ ] **Step 3:** Add one row to `docs/index.md` section 7 ("Specs") in the form of the Spec 1760 row: `| 10002 | [Security and Correctness](../.specify/specs/10002-security-correctness/spec.md) - [plan](...) - [tasks](...) | <status and one-line summary> |`. Section 4 already lists this plan file, so it gets no new row. Add `### Spec 10002: security and correctness fixes` under `## 2026-12-03` in `docs/log.md`, or under a new dated header at the top if the day has changed.
- [ ] **Step 4:** Run `mise exec node@26 -- npm run lint:docs`. Expected: pass. Commit `docs(specs): add Spec 10002 for the security and correctness fixes`.

### Task 2: Dedup keeps the jobs its engine rejects (SEC-1)

**Decision.** The engine keeps rejecting a job with no title or no company, and the aggregator keeps each rejected job as a singleton. Without a company there is no evidence that two postings are the same, and a wrong merge loses a job while a wrong split only shows a duplicate. Turning `rejectInvalid` off would hash an empty company, so two unrelated no-company jobs with the same title would merge. The engine contract (`assignments[i] === null`, `errors`) is unchanged, so a swapped engine behaves the same. Upstream pull request 130 is not in this clone's history (`git log --grep '#130'` finds two docs commits only), so nothing is ported. For the three-job case (one valid, one with `companyName: null`, one with `title: ''`) the response reads `raw_count: 3`, `count: 3`, `deduped: true`, `dedup_metrics: { inputCount: 3, outputCount: 3, mergedPairs: 0 }`. `outputCount` is the engine's count plus the kept singletons. `DedupMetrics` gains no field.

**Files:**
- Modify: `apps/api/src/jobs/jobs.aggregator.ts:605` (the `if (!canonId) continue;` line) and the `dedupMetrics: result.metrics` line. About 10 lines added, 2 changed.
- Test: `apps/api/src/jobs/__tests__/jobs.aggregator.unclustered.spec.ts` (new)

**Interfaces:** Produces the representative id `unclustered:<first 16 hex of sha256(site|id|jobUrl)>` for a rejected job. It is stable across runs and becomes the `dedupKey` only when two representatives would share a key.

- [ ] **Step 1: Write the failing tests.** Build `new JobsAggregator(jobsService as any, new DedupHybridService())` and call `aggregateRaw(jobs, {})`. Then run the file. Expected: the first four fail (`['ok']` returned, `outputCount` 1).
  ```ts
  it('returns all three jobs when two lack a company or a title', ...)
  //  ids sorted equal ['no-company', 'no-title', 'ok']; rawCount 3; outputCount 3
  //  dedupMetrics toMatchObject { inputCount: 3, outputCount: 3, mergedPairs: 0 }
  it('keeps input order', ...)
  it('keeps two no-company jobs with the same title apart, with different dedupKeys', ...)
  it('gives a rejected job the same dedupKey on a second run', ...)
  it('drops a rejected job that an exclusion matched', ...)   // excludeTitleTerms ['data'] removes 'Data Engineer'
  it('still merges two valid duplicates', ...)                 // 2 identical valid + 1 rejected -> 2 out, mergedPairs 1
  ```
- [ ] **Step 2:** In the representative loop, when `canonId` is null: if `exclusion?.verdicts?.[i]` is true, count the row in `droppedClusters` and skip it. Otherwise push the job and its `unclustered:` id. Add the kept count to `dedupMetrics.outputCount` and to the `dedup:` log line. Then run, plus every `jobs.aggregator.*.spec.ts`. Expected: pass.
- [ ] **Unit:** the six tests. **Live:** a real search is not allowed, so add one test to `jobs.controller.spec.ts` that drives `controller.searchJobs` with the real aggregator and engine over a faked fan-out and asserts `res.count === 3` and `res.raw_count === 3`. **Perf:** n/a, one hash per rejected job on a path that already hashes every job.
- [ ] **Step 3:** Add row D-2. Commit `fix(api): keep jobs the dedup engine rejects instead of dropping them`.

### Task 3: API key auth fails closed (SEC-2, SEC-13)

**Decision.** With `auth.enabled=true` and no keys, a standard route answers **503** with `API key auth is enabled but no API_KEYS are configured`. Admin routes already do this in `assertAdminApiKey` (503, because only the operator can fix it and a 401 invites a retry). Probe routes still answer, so the pod stays up. Boot does not refuse to start. It logs one `error` line, because a restart loop hides the reason and a running service states it on every call. SEC-13 is here because it edits the same lines.

**Files:**
- Create: `apps/api/src/auth/auth-state.ts`
- Modify: `apps/api/src/auth/api-key.guard.ts:66,120,152` and its header comment at lines 77-78 (5 changed lines, about 6 added, 1 import), `apps/api/src/main.ts:102` (1 changed line, 1 import); `apps/api/src/auth/include-raw-access.ts` (fork-only, no row) loses the body of `keyListIncludes` and re-exports it from `./auth-state`
- Modify test: `apps/api/src/auth/__tests__/api-key.guard.spec.ts:107` (`allows the request when auth.enabled=true but apiKeys=[]`)
- Test: `apps/api/src/auth/__tests__/api-key.guard.fail-closed.spec.ts` (new)

**Interfaces:** Produces, in `auth-state.ts`, `keyListIncludes(keys: readonly string[], candidate: string): boolean`, moved unchanged from `include-raw-access.ts:84`. `include-raw-access.ts:14` already imports from `./api-key.guard`, so the guard importing from `./include-raw-access` would be a cycle. Both files import it from `./auth-state`, and `include-raw-access.ts` re-exports it so its spec keeps working. Also produces `authBootLine(enabled: boolean, keyCount: number): { level: 'log' | 'error'; message: string }`. Messages: `🔑 API key auth: disabled`, `🔑 API key auth: ENABLED (<n> keys)`, `🔑 API key auth: ENABLED but API_KEYS is empty. Every /api request answers 503 until a key is set.`

- [ ] **Step 1: Write the failing tests** with a fake `ExecutionContext` and a config map. Then run the file. Expected: the first test fails with `returned true`.
  ```ts
  it('enabled=true, apiKeys=[]: a standard route throws ServiceUnavailableException', ...)
  it('enabled=true, apiKeys=[]: a @ProbeRoute() handler still returns true', ...)
  it('enabled=false, apiKeys=[] and enabled=false, apiKeys=["k"]: returns true without a key', ...)
  it('enabled=true, apiKeys=["k"]: no key throws "Missing API Key"; "k" passes; "x" throws "Invalid API Key"', ...)
  it('a key of a different length is refused without a RangeError', ...)
  it('authBootLine(true, 0).level is "error"; authBootLine(false, 0).level is "log"', ...)
  ```
- [ ] **Step 2:** The guard's fast path becomes `!isAdmin && !enabled`. The probe check moves above the new empty-list check. Both `apiKeys.includes(providedKey)` become `keyListIncludes(apiKeys, providedKey)` from `./auth-state`. `main.ts:102` logs through `authBootLine`. Then run. Expected: pass.
- [ ] **Step 3: Update the old rule's test and comment.** The existing test at `api-key.guard.spec.ts:107` now fails. Rename it `throws ServiceUnavailableException when auth.enabled=true but apiKeys=[]` and expect `toThrow(ServiceUnavailableException)`. The guard's header comment bullet that says `auth.enabled=false` or `apiKeys=[]` allows all now reads: `auth.enabled=false` allows all, and `auth.enabled=true` with `apiKeys=[]` answers 503. Then run `apps/api/src/auth/__tests__`. Expected: pass, `include-raw-access.spec.ts` included.
- [ ] **Unit:** the six tests. **Live:** `ENABLE_API_KEY_AUTH=true API_KEYS= mise exec node@26 -- npm run start:dev`, then `curl -s -o /dev/null -w '%{http_code}' localhost:3001/api/sources/health` prints `503`, `localhost:3001/health` prints `200`, and the boot log has the error line. With neither variable set the first curl prints `200`. **Perf:** n/a, one SHA-256 per configured key per request.
- [ ] **Step 4:** Add row D-3. Commit `fix(api): refuse requests when auth is enabled with no keys`.

### Task 4: MCP HTTP mode gets a token, a bind host and Host and Origin checks (SEC-3)

**Decision.** The checks are a middleware of our own. The SDK's `allowedHosts` options are deprecated, and the path of its middleware differs between 1.29.0 (locked today) and 1.32.x (plan 3), so our own code works before and after plan 3. Variables and defaults are in "Needs from plan 3": `MCP_HTTP_TOKEN`, `MCP_HTTP_HOST`, `MCP_ALLOWED_HOSTS`, `MCP_ALLOWED_ORIGINS`. With no token the server starts only when `MCP_HTTP_HOST` is a loopback address, with one warning. On any other host it prints the reason and exits with code 1. Checks on `/mcp`, in order: a `Host` whose name (port ignored) is not listed answers 403. An `Origin` header that is present and not listed answers 403, as the MCP specification of 2026-07-28 requires. A missing or wrong `Authorization: Bearer` answers 401 with `WWW-Authenticate: Bearer`. A request with no `Origin` passes that check, because non-browser clients send none. `GET /health` runs no check, because a probe sends the pod address as `Host`. The token is compared as SHA-256 digests with `timingSafeEqual`. Stdio mode is unchanged. `.deploy/mcp/Dockerfile` sets only `NODE_ENV`, `MCP_TRANSPORT` and `PORT` (lines 23-25), so an image built after this task binds `127.0.0.1` and is unreachable from outside its container. That is a regression for anyone who runs that image. Plan 3 Task 7 sets `MCP_HTTP_HOST=0.0.0.0` in the image and documents the token, and it must land with this task or right after it.

**Files:**
- Create: `apps/mcp/src/http-guard.ts`
- Modify: `apps/mcp/src/index.ts:447-482`, 4 lines (the import, `const guard = loadMcpHttpGuard(process.env)`, `app.use('/mcp', guard.middleware)`, `app.listen(port, guard.host, ...)`); `apps/mcp/README.md`
- Test: `apps/mcp/__tests__/http-guard.spec.ts` (new)

**Interfaces:** Produces `loadMcpHttpGuard(env: NodeJS.ProcessEnv): { host: string; middleware: express.RequestHandler }`. It throws `McpHttpConfigError` when there is no token and the host is not loopback. `index.ts` catches it, prints the message and exits 1.

- [ ] **Step 1: Write the failing tests.** Mount `guard.middleware` at `/mcp` on a bare `express()` app whose handler answers 200, and call it with supertest. Then run the file. Expected: fail, the module does not exist.
  ```ts
  it('throws McpHttpConfigError for MCP_HTTP_HOST=0.0.0.0 with no token', ...)
  it('loads with no token on the default host 127.0.0.1 and lets a request through', ...)
  it('answers 401 with WWW-Authenticate: Bearer when the token is missing or wrong, 200 when right', ...)
  it('answers 403 for Host: evil.example even with the right token', ...)
  it('answers 403 for Origin: https://evil.example even with the right token', ...)
  it('answers 200 for an Origin in MCP_ALLOWED_ORIGINS, and for no Origin header', ...)
  it('accepts Host: my-svc:3002 once MCP_ALLOWED_HOSTS lists my-svc', ...)
  ```
- [ ] **Step 2:** Implement `http-guard.ts` and the four lines. Add an "HTTP mode" section to the README with the four variables. Then run, plus `apps/mcp/__tests__`. Expected: 8 suites pass.
- [ ] **Unit:** the seven tests. **Live:** `MCP_TRANSPORT=http MCP_HTTP_TOKEN=t mise exec node@26 -- npx ts-node apps/mcp/src/index.ts`. A `tools/list` POST to `127.0.0.1:3002/mcp` with no header prints 401, with `Authorization: Bearer t` returns six tools, and with `Origin: https://evil.example` prints 403. With `MCP_HTTP_HOST=0.0.0.0` and no token the process exits 1. **Perf:** n/a.
- [ ] **Step 3:** Add row D-4. Commit `fix(mcp): require a token and validate Host and Origin in HTTP mode`.

### Task 5: `EVER_JOBS_CRAWL_CALLER_OVERRIDES` defaults to `stricter` (SEC-10)

**Decision (owner, 2026-12-03).** The unset default becomes `stricter`. Caller proxies follow it and default to refused. The CLI is the operator's own process, so `apps/cli/src/main.ts` sets `process.env.EVER_JOBS_CRAWL_CALLER_OVERRIDES ??= 'any'` before the app is built, and `--caller-overrides` still wins.

**Files:**
- Modify: `packages/common/src/http/crawl/env.ts:633` (`CALLER_OVERRIDE_POLICIES[0]` becomes `'stricter'`) and `:295` (the `=== undefined ||` clause goes); `apps/cli/src/main.ts` (1 added line); `docs/CRAWL_POLICY.md:107,293`; `docs/questions.md` Q-126; the "default `any`" comments at `resolve.ts:69` and `health.controller.ts:85`
- Test: `packages/common/__tests__/crawl-env.spec.ts`, `apps/cli/__tests__/crawl-options.spec.ts`

- [ ] **Step 1: Write the failing tests.** Then run both files. Expected: the first and third fail.
  ```ts
  it('callerOverrides is "stricter" and crawlCallerProxiesAllowed is false when the variable is unset', ...)
  it('"any" still parses to "any" and allows caller proxies', ...)
  it('under the default a caller minIntervalMs: 0 is rejected and a longer interval than the base is accepted', ...)
  it('the CLI defaults the variable to "any", and --caller-overrides stricter wins', ...)
  ```
- [ ] **Step 2:** Make the two-line change and the CLI line. Then run. Tests that assumed the old default fail. For each, set the variable to `any` in that test or update the expectation, and list the changed spec files in the commit body. Start with the spec files that name `callerOverrides` under `apps/api/src/jobs/__tests__`, `apps/cli/__tests__`, `apps/mcp/__tests__` and `crawl-resolve*.spec.ts`.
- [ ] **Step 3:** `CRAWL_POLICY.md` rows read `stricter`. In Q-126 the Resolution line becomes: **Resolution:** B. The owner decided on 2026-12-03 that this fork defaults to `stricter`. `any` is an explicit operator choice, and the CLI keeps `any`. The Default line stays as history.
- [ ] **Unit:** the four tests. **Live:** start the API with the variable unset. `curl -s localhost:3001/api/sources/linkedin/crawl-policy` shows `meta.globalCallerOverrides: "stricter"`, and with `=any` it shows `"any"`. **Perf:** n/a.
- [ ] **Step 4:** Add row D-5. Commit `fix(common): default caller crawl overrides to stricter`.

### Task 6: Outbound responses have a size cap (SEC-8)

**Decision.** The default is 64 MiB (`67108864`), set by `EVER_JOBS_HTTP_MAX_RESPONSE_BYTES`, and `0` means no cap. The largest limit any plugin sets for itself is SimplifyJobs at 64 MiB, the HTTP memo keeps bodies up to 8 MiB and raw capture allows 20 MiB per source, so 64 MiB refuses nothing a plugin accepts today. A per-request `maxContentLength` still wins, so the 2 MiB and 8 MiB plugin limits stay. An oversize response is not retried.

**Files:**
- Create: `packages/common/src/http/response-cap.ts`
- Modify: `packages/common/src/http/http-client.ts:1147` (1 added line in `axios.create`, 1 import)
- Test: `packages/common/__tests__/http-client-response-cap.spec.ts` (new)

**Interfaces:** Produces `MAX_RESPONSE_BYTES_ENV_VAR`, `DEFAULT_MAX_RESPONSE_BYTES = 64 * 1024 * 1024` and `resolveMaxResponseBytes(env?: Record<string, string | undefined>): number`. Unset, blank or non-numeric gives the default. `0` or negative gives `0`.

- [ ] **Step 1: Write the test that proves the problem.** Start `http.createServer` on `127.0.0.1:0`. It counts requests, serves a 2 MiB body on one path and 2 MiB of zeros with `Content-Encoding: gzip` on another. Build `new HttpClient({ egressAllowHosts: ['127.0.0.1'], retries: 3 })` with the variable set to `1048576`. Then run the file. Expected: the first three fail because the body is returned. If they pass, stop and report.
  ```ts
  it('refuses a 2 MiB body when the cap is 1 MiB', ...)
  it('refuses 2 MiB of gzip that is a few KB on the wire', ...)
  it('does not retry an oversize response', ...)                 // the server saw 1 request
  it('a per-request maxContentLength of 4 MiB lets the 2 MiB body through', ...)
  it('with the variable unset the instance default is 67108864; with 0 there is no cap', ...)
  ```
- [ ] **Step 2:** Implement `response-cap.ts` and pass `maxContentLength` in `axios.create` when the cap is above 0. If the third test still fails, treat axios' `maxContentLength size of ... exceeded` error as final where the client decides to retry. Then run, plus every `http-client*.spec.ts`. Expected: pass.
- [ ] **Unit:** the five tests. **Live:** the tests use a real socket and the real client, which is the live surface. **Perf:** the metric is wall time of `http-client.spec.ts`. Run it before the change for the baseline and after. It fails if the time grows by more than 10 percent.
- [ ] **Step 3:** Add row D-6. Commit `fix(common): cap outbound response size at 64 MiB by default`.

### Task 7: A process-wide limit on concurrent searches (SEC-9)

**Decision.** At most 8 fan-outs run at once, set by `EVER_JOBS_MAX_CONCURRENT_SEARCHES`, and `0` means no limit. A search over the limit is refused at once with **503** and `detail: "Too many searches are running. Retry in a few seconds."`. It is not queued, because a queued request holds a socket and ever-hust aborts at 120 s anyway. The limit sits in `JobsService.searchJobsWithDiagnostics`, the one function REST, NDJSON, GraphQL and the CLI all call. It runs after the controller's cache lookup, so a cache hit uses no slot. Eight is above the GraphQL cap of 5 in Task 11, so one batched operation always fits, and it bounds the worst case at 8 times 64 sources. An NDJSON request has already sent its status, so there the refusal is the `error` line (Task 9 keeps an `HttpException`'s message).

**Files:**
- Create: `apps/api/src/jobs/search-gate.ts`
- Modify: `apps/api/src/jobs/jobs.service.ts:630`. The existing method header is renamed to `private async runSearch(` (1 changed line). A new public `searchJobsWithDiagnostics(input, options = {}): ReturnType<JobsService['runSearch']>` above it returns `runWithSearchSlot(() => this.runSearch(input, options))`. The body's lines do not move, so a later upstream change to the body still applies.
- Test: `apps/api/src/jobs/__tests__/jobs.service.search-gate.spec.ts` (new)

**Interfaces:** Produces `MAX_CONCURRENT_SEARCHES_ENV_VAR`, `DEFAULT_MAX_CONCURRENT_SEARCHES = 8`, `runWithSearchSlot<T>(fn: () => Promise<T>): Promise<T>` (throws `SearchBusyException extends ServiceUnavailableException`, releases in `finally`) and `resetSearchGate(): void` for tests. The counter is module state, so it is process wide and works for a service built without Nest.

- [ ] **Step 1: Write the test that proves the problem.** Reuse the service harness of `jobs.service.plugin-crawl.spec.ts` with one fake scraper whose `scrape` waits on a shared deferred and records how many calls are in flight. Then run the file. Expected: the first fails with 20 in flight. If it passes, stop and report.
  ```ts
  it('20 concurrent searches never run more than 8 scrapes at once, and 12 reject with status 503', ...)
  it('a slot is released when a search throws', ...)             // 8 failing searches, then 1 succeeds
  it('one search at a time is never refused across 50 runs', ...)
  it('two concurrent searches both run', ...)
  it('EVER_JOBS_MAX_CONCURRENT_SEARCHES=0 runs all 20', ...)
  ```
- [ ] **Step 2:** Implement `search-gate.ts` and the wrapper. Then run, plus `apps/api/src/jobs`. Expected: pass. Specs that build the service from its prototype keep working because the gate needs no injection.
- [ ] **Unit:** the five tests. **Live:** a real fan-out is not allowed. Add one supertest case to the same file: a Nest app with the real `JobsController` and a `JobsService` whose `runSearch` blocks, 9 parallel `POST /api/jobs/search`, and exactly one answers 503 with the detail above. **Perf:** the metric is added latency per search. Time 1,000 calls of `runWithSearchSlot(async () => 1)` in the spec. It fails above 1 ms per call on average.
- [ ] **Step 3:** Add row D-7. Commit `fix(api): limit concurrent searches to 8 by default`.

### Task 8: `caCert` loads a certificate and keeps verification on (SEC-4)

**Decision.** `caCert` is a path to a PEM file. The client reads it once per path, trusts it in addition to Node's bundled roots (`ca: [...tls.rootCertificates, pem]`) and always verifies the peer. A path that cannot be read throws `caCert: cannot read <path>` from the constructor. There is no opt-out that skips verification. The flag promised a CA and now delivers one. Callers checked: 332 plugin files pass `input.caCert` straight into `new HttpClient`, so the one constructor fixes them all, and the CLI passes `--ca-cert` through. The REST strip from upstream pull request 167 (`dropCallerCaCert`) stays, because a caller's value would now name a file on the server. `EVER_JOBS_ALLOW_CALLER_INSECURE_TLS=true` keeps its name and now only lets a caller name a server-side CA file.

**Files:**
- Modify: `packages/common/src/http/http-client.ts:1141,1371,2049` (3 changed lines, about 8 added); `packages/common/src/http/crawl/egress-guard.ts:421-456` (`GuardedAgentOptions` gains `ca?: string` and the cache key gains a digest of it); `apps/cli/src/commands/search.command.ts:530` (description becomes `Path to a PEM CA certificate to trust in addition to the system roots`); the comment at `apps/api/src/jobs/search-input.ts:108`
- Test: `packages/common/__tests__/http-client-ca-cert.spec.ts` (new)

- [ ] **Step 1: Write the failing tests.** Write a throwaway PEM string to `os.tmpdir()`. Then run the file. Expected: the first two fail.
  ```ts
  it('throws "caCert: cannot read" for a missing file', ...)
  it('builds an agent that verifies the peer and whose ca contains the PEM and the bundled roots', ...)
  it('reads one path once across two clients', ...)               // spy on fs.readFileSync
  it('new HttpClient({}) has no default https agent', ...)
  it('getGuardedAgents returns different agents for different ca values, each verifying the peer', ...)
  ```
- [ ] **Step 2:** Implement. Both `insecureTls: Boolean(this.caCert)` sites pass `insecureTls: false` and `ca`. Then run, plus every `http-client*.spec.ts` and `crawl-egress-guard.spec.ts`. Update tests that asserted the unverified agent.
- [ ] **Unit:** the five tests. **Live:** `mise exec node@26 -- npm run cli -- search --ca-cert /nonexistent.pem --site linkedin --search-term x` exits 0 and prints `Found 0 jobs`. LinkedIn builds its client inside `scrape` (`linkedin.service.ts:94`), and the fan-out's `Promise.allSettled` turns the throw into a per-source diagnostic, reason `unknown` with detail `caCert: cannot read /nonexistent.pem`. The CLI shows errors and warnings, so stderr has `linkedin search failed: caCert: cannot read /nonexistent.pem` (`jobs.service.ts:1658`). No request is sent, because the throw comes before the first one. **Perf:** n/a, one file read per path per process.
- [ ] **Step 3:** Add row D-8. Commit `fix(common): load the caCert file and keep TLS verification on`.

### Task 9: Error responses stop carrying internal messages (SEC-5)

**Decision.** An error that is not an `HttpException` answers 500 with `{ error: "Internal Server Error", detail: "An unexpected error occurred", requestId }`. The exception is an error with `expose === true` and a numeric `status` from 400 to 499, which is what body-parser raises. It keeps its status, with Node's `STATUS_CODES` text as `error` and `detail`, so an oversize body is a **413** and malformed JSON is a 400. `requestId` comes from `getRequestId()` in `@ever-jobs/common`, falling back to the `x-request-id` header. The summary log line is `✕ <METHOD> <url> <status> [<requestId>] <error>` with no duration, because the filter has no start time. The full message and stack stay in the server log. The NDJSON error line sends `err.message` only for an `HttpException` and otherwise `Internal error (request <id>)`. GraphQL errors with code `INTERNAL_SERVER_ERROR` get the same treatment in Task 11.

**Files:**
- Create: `apps/api/src/filters/public-error.ts`
- Modify: `apps/api/src/filters/http-exception.filter.ts:77-92` (about 8 changed lines), `apps/api/src/jobs/jobs.controller.ts:1013` (1 changed line, 1 import). Lines 1011 and 1012 stay, so the log line keeps the full message, and only what `writer.writeNow` sends changes
- Test: `apps/api/src/filters/__tests__/http-exception.filter.leak.spec.ts` (new)

**Interfaces:** Produces `publicErrorFor(exception: unknown): { status: number; error: string; detail: string } | undefined` (undefined for an `HttpException`, which the filter keeps handling) and `publicMessage(err: unknown, requestId?: string): string` for the NDJSON line and Task 11.

- [ ] **Step 1: Write the failing tests.** A Nest test app with the real filter as `APP_FILTER` and a controller that throws `new Error('connect ECONNREFUSED 10.0.3.7:5432 user=jobs password=hunter2')`. Capture `Logger.prototype.error`. Then run the file. Expected: tests 1, 2, 3 and 5 fail.
  ```ts
  it('a plain Error answers 500 and the body has no "hunter2" and no "10.0.3.7"', ...)
  it('the body carries the requestId sent in x-request-id', ...)
  it('the summary log line has the request id and no 10-digit "ms" number', ...)   // not.toMatch(/\d{10,}ms/)
  it('the full message is still logged once at error level', ...)
  it('a 2 MB JSON body answers 413 and a malformed JSON body answers 400', ...)
  it('a BadRequestException keeps its own message', ...)
  it('publicMessage(new Error("secret")) has no "secret"; for new BadRequestException("bad input") it is "bad input"', ...)
  ```
- [ ] **Step 2:** Implement `public-error.ts`, use it in the filter's non-HTTP branch and summary line, and make the controller's NDJSON catch send `publicMessage(err, getRequestId())`. Then run, plus `jobs.controller.ndjson.spec.ts`. Expected: pass, and the NDJSON line still has `type: 'error'` and a string `message`.
- [ ] **Unit:** the seven tests. **Live:** with the API running, `curl -s -o /dev/null -w '%{http_code}' -X POST localhost:3001/api/jobs/analyze -H 'content-type: application/json' -d '{'` prints `400`, and a 2 MB body prints `413`. `analyze` runs no search. **Perf:** n/a.
- [ ] **Step 3:** Add row D-9. Commit `fix(api): return generic bodies for unhandled errors and a 413 for oversize requests`.

### Task 10: `offset` and `resultsWanted` are checked before a plugin sees them (SEC-6)

**Decision.** Only what the proof showed reaching a plugin is bounded. On the REST DTO `offset` and `resultsWanted` each become `@IsInt() @Min(0)`. The GraphQL input has no `offset` field and its `resultsWanted` already has `@IsInt()` (`gql-types.ts:240-242`), so it gains `@Min(0)` only. Zero stays legal because it works today. Nothing is added for `retries`, `retryBackoff`, `siteType` length or `linkedinCompanyIds`, because the proof showed each is already bounded before a plugin. The CLI calls the service without the validation pipe and is the operator's own input, so it is left alone.

**Files:**
- Modify: `packages/models/src/dtos/scraper-input.dto.ts:141,149` (2 changed lines, 2 added, 1 import line), `apps/api/src/jobs/gql-types.ts:241` (`@Min(0)` above `resultsWanted`, 1 added line, and `Min` joins the `class-validator` import at line 3, 1 changed line)
- Test: `packages/models/__tests__/scraper-input.bounds.spec.ts` (new; use the folder of the nearest models spec)

- [ ] **Step 1: Write the failing tests** with `validate(plainToInstance(ScraperInputDto, body))`. Then run the file. Expected: the first block fails four times.
  ```ts
  it.each([['offset', -100], ['offset', 1.5], ['resultsWanted', -5], ['resultsWanted', 2.5]])('%s %p is invalid', ...)
  it.each([['offset', 0], ['offset', 200], ['resultsWanted', 0], ['resultsWanted', 15], ['resultsWanted', 1000]])('%s %p is valid', ...)
  it('a body with neither field is valid', ...)
  it('retries 1000000, a 5000-entry siteType and retryBackoff "banana" are still valid', ...)
  it('the GraphQL input class refuses resultsWanted -5 and accepts 0', ...)
  ```
- [ ] **Step 2:** Change the decorators on both classes. Then run, plus `gql-types.schema.spec.ts` and `jobs.controller.spec.ts`. Expected: pass.
- [ ] **Unit:** the tests above. **Live:** `curl -s -o /dev/null -w '%{http_code}' -X POST localhost:3001/api/jobs/search -H 'content-type: application/json' -d '{"siteType":["linkedin"],"offset":-100}'` prints `400`. The 400 is raised before any source runs. **Perf:** n/a.
- [ ] **Step 3:** Add row D-10. Commit `fix(models): reject negative and fractional offset and resultsWanted`.

### Task 11: One GraphQL operation runs at most five searches (SEC-7)

**Decision.** A validation rule of our own in a new file, not `@escape.tech/graphql-armor`. The rule is about fifteen lines, `graphql` is already a dependency, and armor's alias, depth and cost limits guard a schema shape this API does not have, since `searchJobs` is the only field that fans out. The cap is 5 `searchJobs` fields per document, set by `EVER_JOBS_GRAPHQL_MAX_SEARCHES_PER_OPERATION`, and `0` means no cap. A document over the cap is refused before anything runs, with HTTP 400, code `GRAPHQL_VALIDATION_FAILED` and the message `Too many searchJobs fields in one operation: <n> (max 5)`. Counting every `searchJobs` field node in the document is an upper bound on what runs, because spreading a fragment twice merges to one field.

**Files:**
- Create: `apps/api/src/config/graphql-security.ts`
- Modify: `apps/api/src/app.module.ts:89` (`introspection: true,` becomes `...graphqlSecurityOptions(),`, 1 changed line, 1 import)
- Test: `apps/api/src/config/__tests__/graphql-security.spec.ts` (new)

**Interfaces:**
- Consumes: `publicMessage` from Task 9 when it has landed, otherwise the fixed string `Internal server error`.
- Produces: `maxSearchFieldsRule(max: number): ValidationRule` and `graphqlSecurityOptions(env?: Record<string, string | undefined>): { validationRules: ValidationRule[]; introspection: boolean; formatError: (formatted: GraphQLFormattedError) => GraphQLFormattedError }`. `introspection` is `true` in this task. Task 13 changes it.

- [ ] **Step 1: Write the failing tests.** Boot a Nest test app with `GraphQLModule.forRoot({ driver: ApolloDriver, autoSchemaFile: true, path: 'graphql', ...graphqlSecurityOptions() })`, the real `JobsResolver` and a fake `JobsService` whose `searchJobsWithDiagnostics` is a `jest.fn`. Then run the file. Expected: fail, the module does not exist.
  ```ts
  it('50 aliased searchJobs fields answer 400 and run 0 searches', ...)
  it('6 aliased fields are refused; 5 run 5 searches; 2 run 2 searches', ...)
  it('a fragment with one searchJobs spread twice runs once', ...)
  it('the cap 0 lets 50 through', ...)
  it('a resolver that throws new Error("secret") returns an error without "secret"', ...)
  ```
- [ ] **Step 2:** Implement the rule with `graphql`'s visitor on `Field` nodes, the options function and the one-line change in `app.module.ts`. Then run, plus every `jobs.resolver*.spec.ts`. Expected: pass.
- [ ] **Unit:** the five tests. **Live:** with the API running, POST a query with six aliased `searchJobs` fields to `localhost:3001/graphql`. It returns HTTP 400 with the message above, and validation fails before any search starts. **Perf:** the metric is validation time of a 5-field query. Call `validate()` 1,000 times in the spec. It fails above 1 ms on average.
- [ ] **Step 3:** Add row D-11. Commit `fix(api): cap searchJobs fields per GraphQL operation at five`.

### Task 12: The egress guard refuses names with no public suffix (SEC-14)

**Decision.** Use `tldts`, which `package.json` already lists and `sitemap.ts` and `host-limiter.ts` already import. A host name that is not an IP literal is refused when `parse(host).isIcann` is not `true`. An IP literal gives `isIcann: null` and `isIp: true`, so a bare `isIcann` test would refuse every IP host. `egressBlockReason` already returns for an IP literal at `egress-guard.ts:250`, before the new check, and the new check also skips a host whose `isIp` is true, so IP hosts go through the range checks alone. Measured with the locked `tldts` on 2026-12-03, `isIcann` is false for `kubernetes.default`, `api.corp`, `api.test`, `foo.local` and `my-svc.svc.cluster.local` (the last two are already refused by the suffix list at line 251), and true for every allowed host below. That refuses most in-cluster and made-up names with no list of our own to keep. The limit is that `prod`, `dev` and `app` are real top-level domains, so `redis.prod` gives `isIcann: true` and still passes. Any `<service>.<namespace>` name whose namespace is a real TLD passes the same way. A "two labels" rule would refuse `example.com`. The check runs on the name, so it also covers a proxied request, whose target is never resolved locally. Three TEST-NET ranges (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`) and Teredo (`2001::/32`) join the private ranges. `EVER_JOBS_CRAWL_EGRESS_ALLOW_HOSTS` remains the way to allow an internal name on purpose.

**Files:**
- Modify: `packages/common/src/http/crawl/egress-guard.ts:55-67,104-134,254` (about 8 added lines, 1 import)
- Test: `packages/common/__tests__/crawl-egress-guard.spec.ts` (add a `describe`)

- [ ] **Step 1: Write the failing tests** on `egressBlockReason` and `isPrivateAddress`. Then run the file. Expected: the first and fifth blocks fail. The second and third pass before and after, and guard against a check that refuses every IP host.
  ```ts
  it.each(['kubernetes.default', 'api.corp', 'api.test'])('%s is refused', ...)
  it.each(['10.0.0.1', '[::1]'])('IP literal %s is refused by its range, not by the suffix rule', ...)   // reason names the range
  it.each(['8.8.8.8', '2606:4700::1'])('public IP literal %s is allowed', ...)
  it.each(['boards.greenhouse.io', 'example.co.uk', 'careers.google', 'jobs.lever.co', 'xn--bcher-kva.de', 'acme.github.io'])('%s is allowed', ...)
  it.each(['192.0.2.1', '198.51.100.7', '203.0.113.9', '2001:0:4136:e378:8000:63bf:3fff:fdd2'])('%s is private', ...)
  it('an allow-listed internal name is still allowed', ...)
  it('redis.prod still passes, because prod is a real TLD (the documented limit)', ...)
  ```
- [ ] **Step 2:** Add the suffix check after the dotless check, skipped when `parse(host).isIp` is true, and the four ranges. Then run, plus `crawl-sitemap.spec.ts` and every `http-client*.spec.ts`. A test that uses a made-up host such as `api.test` now fails. Switch it to `example.com` or allow-list the host in that test.
- [ ] **Unit:** the tests above. **Live:** n/a without a real request. The tests call the exported function the client calls. **Perf:** the metric is time per `egressBlockReason` call. Time 100,000 calls on `boards.greenhouse.io` before and after. It fails if a call gains more than 5 microseconds.
- [ ] **Step 3:** Add row D-12. Commit `fix(common): refuse egress to names without a public suffix`.

### Task 13: API lows (SEC-11, SEC-12, SEC-17)

**Decisions.** SEC-11: when auth is on (`auth.enabled` and at least one key), GraphQL introspection is off and Swagger and Scalar require the API key, answering **403** without a valid one as the guard does. The gate reads the configured paths (`swagger.path`, from `SWAGGER_PATH`, `swg` by default and `api/docs` in the Dockerfile and `docker-compose.yml`; `scalar.path`, from `SCALAR_PATH`, `docs` by default), never a literal. `@nestjs/swagger` also serves `/<swagger path>-json` and `/<swagger path>-yaml`, which an Express mount at `/<swagger path>` does not cover, so the gate is mounted on all four paths. `EVER_JOBS_PUBLIC_DOCS=true` reopens all three. With auth off nothing changes. SEC-12: `credentials` is `true` only when the origin list is explicit, and `false` with `*`. The API authenticates with a header and not a cookie, so no caller loses anything. SEC-17: an expired posting is no longer reported as an off-platform redirect, so `redirectsOffPlatform` is left `undefined`. The hard-coded `sourceCount: 1` stays (see "Not in this plan").

**Files:**
- Create: `apps/api/src/auth/docs-gate.ts`
- Modify: `apps/api/src/main.ts:42` (1 changed line) and before line 69 (1 added line, `app.use(docsPaths(config), docsGate(config))`, after `swaggerPath` and `scalarPath` are read at lines 65 and 67); `apps/api/src/config/graphql-security.ts` (`introspection` follows the rule above); `apps/api/src/jobs/jobs.controller.ts:1186` (1 changed line)
- Test: `apps/api/src/auth/__tests__/docs-gate.spec.ts` (new), `graphql-security.spec.ts`, `jobs.controller.spec.ts`

**Interfaces:** Produces `docsArePublic(env, authEnabled: boolean, keyCount: number): boolean` and `docsPaths(config: ConfigService): string[]` (`/<swagger path>`, `/<swagger path>-json`, `/<swagger path>-yaml`, `/<scalar path>`) and `docsGate(config: ConfigService): express.RequestHandler` (403 without a valid key when docs are not public; compares with `keyListIncludes` from `./auth-state`).

- [ ] **Step 1: Write the failing tests.** Then run the three files. Expected: tests 2, 3, 4 and 6 fail. If test 6 passes on the untouched tree, drop the SEC-17 change and say so in the commit body.
  ```ts
  it('auth off: docs are public and introspection is on', ...)
  it('auth on: GET /docs, /swg, /swg-json and /swg-yaml without a key are 403 and with the key are 200', ...)
  it('auth on with swagger.path "api/docs": /api/docs-json is 403 without a key', ...)
  it('auth on: an introspection query is refused', ...)
  it('auth on and EVER_JOBS_PUBLIC_DOCS=true: both answer', ...)
  it('an expired job gets no redirect reason in legitimacy.reasons', ...)
  ```
- [ ] **Step 2:** Implement the three changes. Then run. Expected: pass.
- [ ] **Unit:** the six tests. **Live:** with `ENABLE_API_KEY_AUTH=true API_KEYS=k SWAGGER_PATH=swg`, `curl -s -o /dev/null -w '%{http_code}' localhost:3001/swg` and `localhost:3001/swg-json` each print `403`, and with `-H 'x-api-key: k'` each prints `200`. `curl -si -H 'Origin: https://a.example' localhost:3001/health` shows no `Access-Control-Allow-Credentials` header. **Perf:** n/a.
- [ ] **Step 3:** Add row D-13. Commit `fix(api): gate docs behind the API key, fix CORS credentials and the legitimacy redirect signal`.

### Task 14: Package and plugin lows (SEC-15, SEC-16, SEC-18, SEC-19)

**Decisions.** SEC-15 and SEC-19 are `reported` only, so if one of their tests passes on the untouched tree, drop that fix and say so in the commit body. SEC-15: `--verbose` prints `Object.keys(jsonInput)` and not the values. SEC-16: `Math.min(...lows)` and `Math.max(...highs)` become a `reduce`. Salary statistics use only compensations that have an interval and fall back to all of them when none has one. `withSalaryCount` is unchanged. SEC-18: CareerJet's id is `careerjet-<first 16 hex of sha256(job.url)>`. SEC-19: each of the six catch blocks calls `classifyScrapeError(err)` and returns it the way `packages/plugins/source-reed/src/reed.service.ts:127` does. No retry and no sleep is added.

**Files:**
- Modify: `apps/cli/src/commands/search.command.ts:163`; `packages/analytics/src/analytics.service.ts:119-134`; `packages/plugins/source-careerjet/src/careerjet.service.ts:172`; the catch blocks in `source-careerbuilder`, `source-monster`, `source-simplyhired`, `source-dice` (HTML path), `source-ats-eploy` and `source-ats-skeeled`. About 3 lines per file. `scripts/__tests__/fixtures/plugin-rules-baseline.json` only if plan 4 created it (Step 3).
- Test: each package's existing `__tests__/*.spec.ts`, or a new `<name>.service.spec.ts` beside it where none exists

- [ ] **Step 1: Write the failing tests.** Then run the Jest pattern for each touched package. Expected: fail as described.
  ```ts
  it('cli: --verbose with --stdin does not print a credential value from the JSON', ...)
  it('analytics: summarize does not throw on 200,000 jobs with salaries', ...)
  it('analytics: an hourly 50 with no interval does not become minSalary when yearly salaries are present', ...)
  it('analytics: uses interval-less salaries when no job has an interval', ...)
  it('careerjet: every job has a non-empty id, the same on a second parse and different for two urls', ...)
  it('<plugin>: a request that fails with a 503 is reported as one diagnostic, not as an empty board', ...)   // one per plugin, HTTP client mocked
  ```
- [ ] **Step 2:** Make the changes. Then run, plus `npm run test:scripts` (the plugin registration check) and each touched package. Expected: pass.
- [ ] **Unit:** the tests above. **Live:** `echo '{"auth":{"token":"s3cret"},"searchTerm":"x","siteType":[]}' | mise exec node@26 -- npm run cli -- search --stdin --verbose 2>&1 | grep -c s3cret` prints `0`. Plugins: n/a, no real site may be called. **Perf:** the metric is `summarize` on 200,000 jobs, timed in the spec. It fails above 2 s.
- [ ] **Step 3: Plan 4's baseline.** This task adds the first `__tests__/*.service.spec.ts` to careerbuilder, monster, dice, careerjet, eploy and skeeled and a diagnostic assertion to simplyhired. If `scripts/__tests__/fixtures/plugin-rules-baseline.json` exists (plan 4 Tasks 4 and 5), its `stopped offending` test now fails for those ids. Regenerate it with plan 4's command, `UPDATE_PLUGIN_RULES_BASELINE=1 mise exec node@26 -- npx jest --testPathPatterns scripts/__tests__/plugin-registration`, then run `npm run test:scripts` without the variable. Expected: pass, with only those ids gone from `noServiceSpec` and `noDiagnostic`. The regenerated file goes in this task's commit. If the file does not exist, plan 4 measures the counts when it lands.
- [ ] **Step 4:** Add row D-14. Commit `fix(plugins): report failed requests, give CareerJet jobs an id and harden salary statistics`.

## Deviation rows

Exact text for `docs/upstream-review/deviations.md`. `Since` is the commit date. `Recorded in` is `Spec 10002` plus the file in the last column.

| Row | Upstream | Ours | Verdict for an upstream change | File |
| --- | --- | --- | --- | --- |
| D-2 | The aggregator drops every job the dedup engine rejects (no title or no company) | Each rejected job is kept as a singleton with an `unclustered:` id, and `dedup_metrics.outputCount` counts it | ADAPT. Keep the singleton branch on any port that touches the representative loop. If upstream stops rejecting in the engine, check for false merges of no-company jobs before adopting. | `jobs.aggregator.unclustered.spec.ts` |
| D-3 | `ApiKeyGuard` admits every request when auth is enabled with no keys, and compares keys with `Array.includes` | A standard route answers 503, probes still pass, keys are compared with `keyListIncludes`, boot logs an error line | ADAPT. Keep the fail-closed branch and the constant-time compare on any port of `api-key.guard.ts`. | `auth-state.ts` |
| D-4 | MCP HTTP mode has no authentication, binds every interface and checks neither `Host` nor `Origin` | `apps/mcp/src/http-guard.ts`: bearer token, bind host `127.0.0.1`, Host and Origin allow-lists | ADAPT. Keep the four guard lines in `startHttp`. If upstream adds its own auth, compare and keep the stricter. | `apps/mcp/README.md` |
| D-5 | `EVER_JOBS_CRAWL_CALLER_OVERRIDES` defaults to `any` | Defaults to `stricter`. The CLI sets `any` for itself | ADAPT. Keep the default on any port of `crawl/env.ts`. A new upstream test that assumes `any` sets the variable. | `docs/questions.md` Q-126 |
| D-6 | `HttpClient` sets no response size limit | `maxContentLength` defaults to 64 MiB (`EVER_JOBS_HTTP_MAX_RESPONSE_BYTES`) | ADAPT. Keep the one line in `axios.create`. A plugin that needs more sets its own per-request limit. | `response-cap.ts` |
| D-7 | Nothing limits concurrent searches | `searchJobsWithDiagnostics` is a wrapper that takes a slot (default 8). The upstream body is `runSearch` | ADAPT. An upstream change to the method body applies to `runSearch`. A change to its signature is mirrored in the wrapper. | `search-gate.ts` |
| D-8 | `caCert` turns certificate checks off and reads no file | `caCert` is read as a PEM file and added to the bundled roots. Verification stays on. An unreadable path throws | ADAPT. Never port a line that turns verification off for `caCert`. | `http-client-ca-cert.spec.ts` |
| D-9 | An unhandled error's message is returned in `detail` and in the NDJSON error line. Body-parser errors answer 500 | Generic body with `requestId`. 413 and 400 for parser errors. The NDJSON line carries only an `HttpException` message | ADAPT. Keep `publicErrorFor` and `publicMessage` on any port of the filter or of the NDJSON catch block. | `public-error.ts` |
| D-10 | `offset` and `resultsWanted` accept any number | Both are `@IsInt() @Min(0)` on the REST DTO. The GraphQL `resultsWanted` gains `@Min(0)` | ADAPT. Keep the decorators on any port of `scraper-input.dto.ts` or `gql-types.ts`. | `scraper-input.bounds.spec.ts` |
| D-11 | GraphQL has no validation rules and returns raw error messages | `graphqlSecurityOptions()` adds a cap of 5 `searchJobs` fields and masks internal errors | ADAPT. Keep the spread in `app.module.ts`. If upstream adds graphql-armor, keep our cap unless armor is configured to do the same. | `graphql-security.ts` |
| D-12 | The egress guard passes multi-label names with no public suffix, three TEST-NET ranges and Teredo | Non-IP names whose suffix is not ICANN (`tldts`) and those ranges are refused. A name under a real TLD such as `.prod` still passes | ADAPT. Keep the suffix check on any port of `egress-guard.ts`. | `crawl-egress-guard.spec.ts` |
| D-13 | With auth on, Swagger, Scalar and introspection answer without a key. CORS sends `*` with credentials. An expired job is flagged as an off-platform redirect | Docs and introspection need the key unless `EVER_JOBS_PUBLIC_DOCS=true`. Credentials only with explicit origins. No redirect flag from `expired` | ADAPT. Keep the lines in `main.ts` and `jobs.controller.ts`. | `docs-gate.ts` |
| D-14 | CLI `--verbose` prints stdin JSON. Salary statistics spread large arrays and mix pay periods. CareerJet ids are `null`. Six plugins report a failed request as an empty board | Keys only. `reduce` and interval-aware statistics. A hashed id. `classifyScrapeError` in each catch | ADAPT per file. An upstream rewrite of one of the plugin services is adopted if it reports the failure. Otherwise re-apply our lines. | the tests of Task 14 |

## Needs from plan 3

No new package. Plan 3 owns `.env.example`, both Dockerfiles, the compose files, `.deploy/` and `ci.yml`, and it sets or documents every variable below. Plan 3 copies names and defaults from this table.

| Variable | Default | Note |
| --- | --- | --- |
| `EVER_JOBS_CRAWL_CALLER_OVERRIDES` | `stricter` (was `any`) | the comment at `.env.example:132` |
| `EVER_JOBS_HTTP_MAX_RESPONSE_BYTES` | `67108864` | `0` is no cap |
| `EVER_JOBS_MAX_CONCURRENT_SEARCHES` | `8` | `0` is no limit |
| `EVER_JOBS_GRAPHQL_MAX_SEARCHES_PER_OPERATION` | `5` | `0` is no cap |
| `EVER_JOBS_PUBLIC_DOCS` | `false` | only matters with auth on |
| `MCP_HTTP_TOKEN` | none | bearer token for `POST /mcp`, required off loopback. Pass it as a secret, never bake it into the image |
| `MCP_HTTP_HOST` | `127.0.0.1` | plan 3 Task 7 sets `0.0.0.0` in `.deploy/mcp/Dockerfile`, which makes the token mandatory. The Dockerfile sets no host today, so plan 3 Task 7 lands with Task 4 or right after |
| `MCP_ALLOWED_HOSTS` | `localhost,127.0.0.1,[::1]` | compose and the k8s manifest add the service name |
| `MCP_ALLOWED_ORIGINS` | empty | exact origins a browser client may send |

If plan 3 turns auth on by default in compose, it needs a non-empty `API_KEYS`, or every `/api` call answers 503 (Task 3). The SDK bump to 1.32.x needs no change here.

## Not in this plan

- The real `sourceCount` for legitimacy (SEC-17, second half). It needs the cluster size on the job DTO, which is a contract change. Left for a later spec.
- Persisting unclustered jobs to the job store. `maybePersist` receives only the engine's canonical records, as before.
- A redirect from an `egressAllowHosts` host to a private address (SEC-14, third gap). No production code sets that option.
- A DNS check for a proxied request's target. The proxy resolves the name. The suffix rule in Task 12 covers the in-cluster names the register gives, except a namespace that is a real TLD such as `prod`.
- A `Retry-After` header on the 503 from Task 7, a queue for searches, and an option that skips TLS verification. Nobody has asked for them.
- Size limits on pages fetched through the browser pool, which is outside `HttpClient`, and limits on GraphQL depth, cost or aliases of other fields, since no other field fans out.
- `.env.example`, compose, Dockerfiles and dependency versions (plan 3). `CONTRIBUTING.md`, `tool_manifest.json` and the rule files (plan 4). HUST-1 and HUST-2 (ever-hust).
- The warning text in `dropCallerCaCert`. Only its comment is corrected.

## Review record

Fix round of 2026-12-03, each finding checked against the code before the edit.

- P2-1 applied. Task 12 refuses `kubernetes.default`, `api.corp`, `api.test`, skips IP literals, pins `redis.prod` passing as the stated limit.
- P2-2 applied. Task 3 Step 3 updates `api-key.guard.spec.ts:107` and the guard's header comment.
- P2-3 applied. Task 10 and D-10 add `@Min(0)` to the GraphQL `resultsWanted` only.
- P2-4 applied. Task 9 changes `jobs.controller.ts:1013`, so the log keeps the full message.
- P2-5 applied. Task 4, the landing order and the table say the MCP image binds loopback until plan 3 Task 7 lands, and list the cross-plan dependencies.
- P2-6 applied. Task 8's live check expects exit 0, a `linkedin` diagnostic and the error log line.
- P2-7 applied. Task 13 gates `-json` and `-yaml` and reads the configured paths.
- P2-8 applied. Task 13 answers 403.
- P2-9 applied. `keyListIncludes` moves to `auth-state.ts`. `include-raw-access.ts` re-exports it.
- P2-10 applied. Task 14 Step 3 regenerates plan 4's baseline when it exists.
- P2-11 applied. Task 13 cites line 1186. Lines 102, 42, 65, 67, 69, 1013, 630 and 605 were re-checked.
- P2-12 applied. Every variable and default matches the tasks. The intro now names everything plan 3 owns.
- Cross-plan decision 5 applied to Task 1 Step 3 (one section 7 row).

## Unproven

- No test in this plan has been run, because the repo has no `node_modules` until plan 1 lands. SEC-8 and SEC-9 were read, not run. Tasks 6 and 7 stop if their first test passes on the untouched tree.
- That axios counts decompressed bytes against `maxContentLength`, and that the client's retry loop treats the oversize error as final. Task 6's second and third tests decide both.
- The `tldts` verdicts in Task 12 were measured on 2026-12-03 with the locked version, not through `egressBlockReason`. A top-level domain newer than the bundled list is refused until `tldts` is updated or the host is allow-listed. A `<service>.<namespace>` name whose namespace is a real TLD (`redis.prod`, `api.dev`, `web.app`) still passes the guard. Only `EVER_JOBS_CRAWL_EGRESS_ALLOW_HOSTS` discipline and the DNS check on direct requests stand between it and the cluster.
- That body-parser errors reach `HttpExceptionFilter` with `expose` and `status` set. The proof's 500 with the parser's message implies it. Task 9's fifth test decides it.
- That a `caCert` client's CA also applies to requests sent through a proxy agent. Only the direct agents were read.
- How ever-hust's circuit breaker counts a 503. Its client retries a 5xx twice from a 500 ms base (`ever-hust/packages/jobs-api/src/index.ts:175-180,266`). Whether repeated 503s open the breaker was not traced.
- That scrapers left running after the deadline are few enough that releasing the slot when the search returns keeps real concurrency near 8.
- How many existing tests assume the `any` default (Task 5) or a made-up host name (Task 12). The count is known after the first `test:core` run. Also that `apps/cli/src/main.ts` runs before the crawl environment is first parsed. `package.json` names it as the CLI entry. The parse order was not traced.
