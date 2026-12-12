# Spec 10063 — Search outcome and duration metrics

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10063 |
| Status       | done |
| Area         | `apps/api/src/metrics/metrics.service.ts`, `apps/api/src/jobs/jobs.controller.ts`; tests beside them; `docs/API_CHANGELOG.md`, `docs/UPGRADE_GUIDE.md` |
| Last updated | 2026-12-11 |

Plan 16 P3 ([plan](../../../docs/plans/completed/2026-12-11-plan-16-after-0-13-2.md), finding F8). Every claim below was read at `1098ebad5` on 2026-12-11.

## 1. Problem

An operator cannot read from `/metrics` how many searches ran, how long they took or how they ended.

- The NDJSON search returns a `StreamableFile` before scraping starts (`streamNdjson`), and `metrics.interceptor.ts` records the request when the handler returns. Every NDJSON search, which is every Assay sync, therefore reads as a `201` that took about 0 s in `ever_jobs_http_request_duration_seconds`.
- That histogram's buckets stop at 10 s, while the default fan-out deadline is 120 s.
- A search the gate refuses (`SearchBusyException`) inside an NDJSON stream arrives after the `201` header as an `error` line, so no HTTP metric sees it. Neither does a crawl cut short by the deadline.

## 2. Scope

1. `MetricsService` gains a counter and a histogram, defined like `cacheTimeoutsTotal`:
   - `ever_jobs_searches_total{format,outcome}`;
   - `ever_jobs_search_duration_seconds{format}`, buckets `[0.5, 1, 5, 15, 30, 60, 120, 300, 600]`.
2. `MetricsService.recordSearch(format, outcome, durationSeconds)` always counts, and observes the duration for every outcome except `refused` (a refused search did no work).
3. `format` is `ndjson` for the stream and `json` for the buffered response (JSON and CSV share it).
4. `outcome`:
   - `refused`: the search gate threw `SearchBusyException`;
   - `cancelled`: `SearchCancelledError` (the client left during the fan-out), or the NDJSON client left before or while the lines were written;
   - `incomplete`: the search returned with `completeness.complete === false`;
   - `complete`: it returned otherwise, including a cache hit with no completeness record;
   - `error`: any other throw.
5. NDJSON: `produceNdjson` holds the outcome in one local and records it in a single `finally`, so no exit can skip or repeat it. A client that leaves while the end line waits is `cancelled`. The duration runs from `startedAt` (before the cache lookup) to the end of the stream.
6. JSON: the `runSearch` call is wrapped the same way. The duration is the search itself; pagination, filtering and enrichment after it are not timed.
7. `JobsController` takes `MetricsService` as an optional last constructor parameter; with none bound it records nothing.

## 3. Non-goals

- GraphQL and `/analyze` searches (the `format` label leaves room for them).
- Per-source metrics; `ever_jobs_scraper_*` already covers sources.
- The HTTP histogram, the `201` of an NDJSON request and the access log stay as they are. The `NDJSON stream complete` log line already carries the duration.

## 4. Contracts

- Two new series on `/metrics`. No existing series, label or response changes.
- Cardinality: 2 formats × 5 outcomes for the counter, 2 formats × 11 bucket lines for the histogram.

## 5. Test plan

- `metrics.service.spec.ts`: `recordSearch('ndjson', 'incomplete', 42)` gives `ever_jobs_searches_total{format="ndjson",outcome="incomplete"} 1` and a `le="60"` bucket of 1; `recordSearch('json', 'refused', 0)` counts 1 and adds no duration sample for `json`.
- `jobs.controller.ndjson.spec.ts`: one case per exit of `produceNdjson`, each asserting exactly one `recordSearch('ndjson', <outcome>, <number>)`: `complete`; `incomplete` (a `stopReason`); `cancelled` before streaming, between job lines, and on `SearchCancelledError`; `refused`; `error`.
- `jobs.controller.spec.ts`: a JSON search records `complete` once; `completeness.complete === false` records `incomplete`; `SearchBusyException` records `refused` and still answers 503; a disconnect records `cancelled` and answers 499.
- Every new case fails before the change. Type check, `test:core`, `lint:docs`.
