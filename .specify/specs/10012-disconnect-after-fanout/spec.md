# Spec 10012 — No work after the fan-out for a caller who has gone

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10012 |
| Status       | done |
| Area         | Search API (`apps/api/src/jobs`) |
| Last updated | 2026-12-06 |

A follow-up to [Spec 10011](../10011-disconnect-stops-search/spec.md), which stops the fan-out when a search's caller disconnects but did not cover the steps after it or the analyze route. Plan 7 Phase A ([`docs/plans/completed/2026-12-06-plan-7-audit-follow-ups.md`](../../../docs/plans/completed/2026-12-06-plan-7-audit-follow-ups.md)); decision D4 in Q-153. Figures are labelled **read** (from code, with the place) or **inferred**.

## 1. Problem

1. **Liveness probes after the fan-out.** With `liveness=true`, `applyCorpusSignals` (`jobs.controller.ts:1043`) probes each returned job's URL through `enrichLiveness` (:1091): up to `EVER_JOBS_LIVENESS_MAX_URLS` (100 by default), 5 at a time, each with a 15 s timeout, the batch cut at `EVER_JOBS_LIVENESS_DEADLINE_MS` (60 s) (read). These are requests to third-party hosts. The JSON and CSV routes call it (:508) with no disconnect check, so a caller who leaves after the fan-out still gets the whole batch sent for it, and on a cache hit, where nothing is trusted as fresh, every job is probed (read). The NDJSON route checks `writer.isClosed` once, before the batch (:975), and probes already running when the consumer leaves run to the deadline (read).
2. **`/api/jobs/analyze` never sees a disconnect.** It calls `JobsService.searchJobs(input)` (:710) with no signal, so its fan-out runs to the deadline after the caller has gone (read).

Nothing else after the fan-out sends a request: the cache write, dedup, persistence, career-level classification and the legitimacy check are local (read).

## 2. Scope

- The liveness batch stops when the caller is gone: no probe starts, and probes in flight are aborted, on the JSON, CSV and NDJSON routes.
- `/api/jobs/analyze` passes the caller's disconnect signal to the fan-out and answers 499 when its caller has gone.

## 3. Non-goals

- The cache write, dedup, persistence, classification and legitimacy: local work, and a complete cached result serves the next caller.
- Working scrapes, which still run to their end (Spec 10008 §5.3).
- GraphQL and the MCP server, which run no liveness probes (read: `jobs.resolver.ts`; the MCP server sends no query string, `apps/mcp/src/tools.ts:671`).

## 4. Contracts

- `applyCorpusSignals(jobs, liveness, legitimacy, trustSince?, signal?)`: when `signal` is already aborted it returns at once and logs one warning; otherwise the liveness batch runs in a scrape context whose signal aborts at the deadline or at `signal`, whichever comes first. Probes stopped this way leave their jobs `uncertain`, as a deadline does today. A caller who stays sees no change, the 60 s deadline included.
- `POST /api/jobs/analyze`: a caller who leaves before the fan-out ends gets 499 `Client Closed Request`, logged at warn, as `/search` does (Spec 10011 §5.7). The request and response shapes do not change. A caller who stays sees no change. Assay's `analyzeJobs` client method has no caller (read), so no consumer sees the status.

## 5. Test plan

| Id | Where | Assertion |
| --- | --- | --- |
| T1 | `jobs.controller.liveness-listed.spec.ts` | A complete fan-out followed by an unfinished `res` close: `checkBatch` is not called. |
| T2 | same | A close while `checkBatch` runs aborts the scrape-context signal it runs under. |
| T3 | same | A cache hit with the close during the lookup: `checkBatch` is not called. |
| T4 | same | A caller who stays: the batch's signal is not aborted at the start, and still aborts at a short `EVER_JOBS_LIVENESS_DEADLINE_MS`. |
| T5 | `jobs.controller.liveness-listed.spec.ts` (the `ndjson` row of T2's `it.each`) | T2 for NDJSON. |
| T6 | `jobs.controller.spec.ts` | `/analyze` closed unfinished: 499, and the fan-out's signal is aborted. |
| T7 | same | `/analyze` closed after it finished: the analysis is returned and nothing is aborted. |

Each test fails before the change for the stated reason, then passes. `test:core` stays green.
