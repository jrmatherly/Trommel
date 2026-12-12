# Spec 10002 — Security and correctness fixes

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10002 |
| Status       | done |
| Area         | API, HTTP client, MCP server, plugins |
| Last updated | 2026-12-03 |

## 1. Problem

Findings from the [audit register](../../../docs/plans/completed/2026-12-03-audit-findings.md):

- **SEC-1** (high). Dedup drops every job with no company name or no title, and dedup is on by default. Nothing in the response names the lost jobs.
- **SEC-2** (high). With `ENABLE_API_KEY_AUTH=true` and an empty `API_KEYS`, the guard admits every request, and the boot log gives no warning.
- **SEC-3** (high). The MCP server's HTTP mode has no authentication, binds every interface and checks neither `Host` nor `Origin`.
- **SEC-4** (medium). `caCert` never loads a certificate. It turns certificate checks off, and a missing file raises no error.
- **SEC-5** (medium). An unhandled error's message reaches the caller in `detail`, in the NDJSON error line and in GraphQL errors. A body over body-parser's limit answers 500, not 413.
- **SEC-6** (medium). A negative or fractional `offset` and a negative `resultsWanted` pass validation and reach a plugin.
- **SEC-7** (medium). One GraphQL operation with 50 aliased `searchJobs` fields runs 50 searches.
- **SEC-8** (high). Outbound responses have no size cap.
- **SEC-9** (high). Nothing limits how many searches run at once.
- **SEC-10** (high). By default any caller can turn off per-host pacing and back-off and set its own proxies for every source that is not locked.
- **SEC-11** (low). With auth on, GraphQL introspection, the Apollo sandbox, Swagger and Scalar answer without a key.
- **SEC-12** (low). The default CORS setting sends `Access-Control-Allow-Origin: *` with `Allow-Credentials: true`.
- **SEC-13** (low). The standard key check uses `Array.includes`, not the constant-time `keyListIncludes`.
- **SEC-14** (medium). The egress guard passes two-label in-cluster names such as `kubernetes.default`, and three TEST-NET ranges and Teredo are not treated as private.
- **SEC-15** (low). The CLI's `--verbose` prints the whole `--stdin` JSON, including source credentials.
- **SEC-16** (low). Salary statistics mix pay periods when a compensation has no interval, and `Math.min(...lows)` throws on about 150,000 elements.
- **SEC-17** (low). The legitimacy input hard-codes `sourceCount: 1`, and an expired posting is reported as an off-platform redirect.
- **SEC-18** (low). CareerJet builds every job with `id: null`.
- **SEC-19** (low). Six plugins report a failed request as an empty board.

## 2. Scope

The fourteen tasks of [the plan](../../../docs/plans/completed/2026-12-03-plan-2-security-correctness.md): this spec folder, then one task per fix (SEC-1; SEC-2 and SEC-13; SEC-3; SEC-10; SEC-8; SEC-9; SEC-4; SEC-5; SEC-6; SEC-7; SEC-14; SEC-11, SEC-12 and SEC-17; SEC-15, SEC-16, SEC-18 and SEC-19). Each fix lives in a new fork-only file where it can, each changed upstream file gets a row in `docs/upstream-review/deviations.md`, and each fix starts from a failing test in the repo.

## 3. Non-goals

- The real `sourceCount` for legitimacy (SEC-17, second half). It needs the cluster size on the job DTO, which is a contract change.
- Persisting unclustered jobs to the job store. `maybePersist` receives only the engine's canonical records, as before.
- A redirect from an `egressAllowHosts` host to a private address (SEC-14, third gap). No production code sets that option.
- A DNS check for a proxied request's target. The proxy resolves the name.
- A `Retry-After` header on the 503 from Task 7, a queue for searches, and an option that skips TLS verification.
- Size limits on pages fetched through the browser pool, and limits on GraphQL depth, cost or aliases of other fields.
- `.env.example`, compose, Dockerfiles and dependency versions (plan 3). `CONTRIBUTING.md`, `tool_manifest.json` and the rule files (plan 4). HUST-1 and HUST-2 (ever-hust).
- The warning text in `dropCallerCaCert`. Only its comment is corrected.

## 4. Contracts

### Environment variables

Plan 3 sets or documents each one and copies names and defaults from this table.

| Variable | Default | Note |
| --- | --- | --- |
| `EVER_JOBS_CRAWL_CALLER_OVERRIDES` | `stricter` (was `any`) | the CLI sets `any` for itself |
| `EVER_JOBS_HTTP_MAX_RESPONSE_BYTES` | `67108864` | `0` is no cap |
| `EVER_JOBS_MAX_CONCURRENT_SEARCHES` | `8` | `0` is no limit |
| `EVER_JOBS_GRAPHQL_MAX_SEARCHES_PER_OPERATION` | `5` | `0` is no cap |
| `EVER_JOBS_PUBLIC_DOCS` | `false` | only matters with auth on |
| `MCP_HTTP_TOKEN` | none | bearer token for `POST /mcp`, required off loopback |
| `MCP_HTTP_HOST` | `127.0.0.1` | |
| `MCP_ALLOWED_HOSTS` | `localhost,127.0.0.1,[::1]` | |
| `MCP_ALLOWED_ORIGINS` | empty | exact origins a browser client may send |

### Response changes

- **Task 2 (dedup).** A job the engine rejects is kept as a singleton with the representative id `unclustered:<first 16 hex of sha256(site|id|jobUrl)>`. For one valid job, one with `companyName: null` and one with `title: ''`, the response reads `raw_count: 3`, `count: 3`, `deduped: true`, `dedup_metrics: { inputCount: 3, outputCount: 3, mergedPairs: 0 }`. `DedupMetrics` gains no field.
- **Task 3 (auth).** With auth enabled and no keys, a standard route answers **503** with `API key auth is enabled but no API_KEYS are configured`. Probe routes still answer. Boot logs one `error` line.
- **Task 7 (search limit).** A search over the limit answers **503** with `detail: "Too many searches are running. Retry in a few seconds."`. On NDJSON the refusal is the `error` line.
- **Task 9 (error bodies).** An error that is not an `HttpException` answers 500 with `{ error: "Internal Server Error", detail: "An unexpected error occurred", requestId }`. A body-parser error keeps its status: an oversize body is **413** and malformed JSON is **400**. The NDJSON error line keeps `type: "error"` and a string `message`, which carries an `HttpException`'s message and otherwise `Internal error (request <id>)`.

## 5. Test plan

| Task | Test file |
| --- | --- |
| 2 | `apps/api/src/jobs/__tests__/jobs.aggregator.unclustered.spec.ts` (new), one case in `jobs.controller.spec.ts` |
| 3 | `apps/api/src/auth/__tests__/api-key.guard.fail-closed.spec.ts` (new), `apps/api/src/auth/__tests__/api-key.guard.spec.ts` |
| 4 | `apps/mcp/__tests__/http-guard.spec.ts` (new) |
| 5 | `packages/common/__tests__/crawl-env.spec.ts`, `apps/cli/__tests__/crawl-options.spec.ts` |
| 6 | `packages/common/__tests__/http-client-response-cap.spec.ts` (new) |
| 7 | `apps/api/src/jobs/__tests__/jobs.service.search-gate.spec.ts` (new) |
| 8 | `packages/common/__tests__/http-client-ca-cert.spec.ts` (new) |
| 9 | `apps/api/src/filters/__tests__/http-exception.filter.leak.spec.ts` (new) |
| 10 | `packages/models/__tests__/scraper-input.bounds.spec.ts` (new) |
| 11 | `apps/api/src/config/__tests__/graphql-security.spec.ts` (new) |
| 12 | `packages/common/__tests__/crawl-egress-guard.spec.ts` (a new `describe`) |
| 13 | `apps/api/src/auth/__tests__/docs-gate.spec.ts` (new), `graphql-security.spec.ts`, `jobs.controller.spec.ts` |
| 14 | each touched package's existing `__tests__/*.spec.ts`, or a new `<name>.service.spec.ts` beside it |

Each task also runs `npm run test:core`, the type check and, after a docs change, `npm run lint:docs`.
