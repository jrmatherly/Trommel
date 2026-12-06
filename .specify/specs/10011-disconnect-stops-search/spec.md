# Spec 10011 — A search stops working when its caller goes

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10011 |
| Status       | in progress |
| Area         | Search fan-out (`apps/api/src/jobs`), MCP server (`apps/mcp`) |
| Last updated | 2026-12-06 |

Q-152 was decided on 2026-12-06: A+ (act at the disconnect for NDJSON) now, C+ (JSON, GraphQL and the MCP server) as its second step, B (abort working scrapes) declined. Figures are labelled **read** (from code, with the place), **measured** (scratch reproductions against the real `HostLimiter` and `FanoutPool`, 2026-12-06, not kept) or **inferred**. Q-152 in `docs/questions.md` has the evidence in full.

## 1. Problem

A search that has lost its caller keeps scraping.

1. **NDJSON, parked scrapes.** The close handler (`jobs.controller.ts:888`) closes the writer, but the fan-out reads `isCancelled` only before a source starts and in `FanoutPool.poll()`, which runs at a park, an unpark or a finish. Nothing runs at the disconnect. A scrape parked on a cooling host (cool-down up to `maxRetryAfterMs`, 60 s by default) is aborted only at the next pool event, and the scrape whose grant ends the wait sends its request (measured: 5,002 ms to stop with nothing else running and one request sent; 3,002 ms with a 3 s working scrape alongside; 502 ms when the pool polls at the disconnect).
2. **NDJSON, multi-location sources.** A working source searching several locations starts the rest after a disconnect: its `cancel` controller is aborted only while it is parked (read, `jobs.service.ts:1084`, `:1501`).
3. **NDJSON, heartbeat.** The heartbeat timer ticks every 10 s until the fan-out ends; its writes are dropped by the closed writer (read).
4. **JSON and GraphQL.** Neither passes a cancel to `runSearch` (read, `jobs.controller.ts:456`, `jobs.resolver.ts`), so a search runs to its deadline after the client leaves (audit register: client gone at 20 s, server ran 120 s; the deployment's deadline is 300 s).
5. **MCP.** The tool handler (`apps/mcp/src/index.ts:247`) ignores the SDK's per-request `signal`, so a cancelled tool call or a closed MCP session leaves its `POST /api/jobs/search` running until the MCP server's own timeout (330 s in the deployment).

What it costs (inferred): a parked scrape's queued request keeps its place in the host's FIFO queue, so other searches' requests to that host wait behind it; requests nobody reads go to third-party hosts; the search keeps a search-gate slot (8 by default).

## 2. Goal

When the caller of a search goes, the search stops starting work at once: no parked scrape sends its request, no further source or location starts, and the timers stop. A working scrape still runs to its end (Spec 10008 §5.3), and the answer is still never cached, deduped or persisted when it is partial.

## 3. Scope

### Phase 1 (A+): NDJSON

1. `SearchRunOptions.signal?: AbortSignal` replaces `isCancelled` (§5.1). The service reads `signal.aborted` where it read `isCancelled()`.
2. `FanoutPoolOptions.signal` replaces `isCancelled`. The pool listens for `abort` once and polls at once; `close()` removes the listener after the fan-out joins (§5.2).
3. A multi-location source checks the search's signal before each location (§5.3).
4. The NDJSON route owns one `AbortController` per request. Its close handler, when the end line has not been written, closes the writer, stops the heartbeat and aborts the controller (§5.4).
5. The controller comment at `jobs.controller.ts:884-887` says what happens: working scrapes hold the search until they settle or the deadline cuts them.

### Phase 2 (C+): JSON, GraphQL, MCP

6. The JSON route aborts its search's signal on `res` `close` when `res.writableFinished` is false (§5.5).
7. The GraphQL resolver does the same through `ctx.req.res`, and checks `result.cancelled` before caching (§5.6).
8. A cancelled JSON search answers `499`; a cancelled GraphQL search ends in a GraphQL error with code `CLIENT_CLOSED_REQUEST` (§5.7).
9. The MCP server passes the tool call's `extra.signal` to its API request (§5.8).

## 4. Non-goals

- **Working scrapes are not aborted** (Q-152 option B, declined). A search whose sources have all started still finishes, and its complete result is cached for the next caller. Spec 10008 §5.3 stands.
- **No signal in the plugin contract.** `IScraper.scrape` and `ScraperInputDto` do not change: each scrape's abort already rides in the scrape context to `HttpClient` (Spec 1690).
- **No new request context.** `requestContextMiddleware` keeps only the request id.
- **robots.txt joiners.** A parked scrape that joined another scrape's robots.txt fetch still waits for that fetch to settle (`docs/log.md`, Spec 10008 Task 5 review). Unchanged.
- **The shutdown drain.** It already releases a request at `res` `close`; after this spec there is less detached work for SIGTERM to cut. Unchanged.
- **Assay.** Its sync reads NDJSON and aborts on its own timeouts; it gains from Phase 1 with no change.

## 5. Design

### 5.1 The search signal

`SearchRunOptions.isCancelled?: () => boolean` becomes `signal?: AbortSignal`. In `searchJobsWithDiagnostics`, `isCancelled` becomes `() => options.signal?.aborted === true`; the try/catch around a throwing callback goes, since reading a flag cannot throw. Every caller and spec that passes `isCancelled` passes a signal instead (about 29 uses in 10 files, most of them tests). One way to say "cancelled", per Migrate Callers Then Delete Legacy APIs.

### 5.2 The pool

- `FanoutPoolOptions.signal?: AbortSignal` replaces `isCancelled`.
- `poll` becomes an arrow-function field so it can be the listener: `if (this.cancelled || !this.options.signal?.aborted) return;` then, as today, mark cancelled and abort every parked scrape.
- The constructor adds `signal.addEventListener('abort', this.poll, { once: true })`; `close()` removes it. The service calls `pool.close()` after the join (`jobs.service.ts:1180`), so a long-lived signal holds no pool (measured: 20 pools on one signal, no `MaxListeners` warning; an abort after `close()` changes nothing).
- Races (read, `host-limiter.ts`): a grant and the abort are separate macrotasks. If the grant runs first the scrape is working and sends its request; if the abort runs first the queued waiter is dropped and nothing is sent. A disconnect before the pool exists, or during the cache lookup, is caught by the worker's check before each source; the result is `cancelled` and the route throws `SearchCancelledError` as today.

### 5.3 Multi-location sources

Before each location, `runLocationLoop` checks the search's signal as well as the source's own `cancel`, and records the skip the same way (`cancelled_skipped`, `callerGoneSkip`). A location in flight runs to its end.

### 5.4 The NDJSON route

```ts
const ctl = new AbortController();
res?.once?.('close', () => {
  if (writer.isClosed) return;
  this.logger.warn('NDJSON client disconnected before the end line');
  writer.abort();
  stopHeartbeat();
  ctl.abort();
});
// …
signal: ctl.signal,
```

### 5.5 The JSON route

The route already has `@Res({ passthrough: true }) res` (`jobs.controller.ts:329`). It creates an `AbortController`, and `res.once('close', () => { if (!res.writableFinished) ctl.abort(); })`. The test is `writableFinished`, not `req` `close`: on Node 26 `req` emits `close` as soon as its body is read, also when the client stays (measured on 26.14.0).

### 5.6 The GraphQL resolver

The resolver reaches the response as `ctx.req.res`, as `gql-throttler.guard.ts` does, and wires the signal like §5.5. Every field of one operation shares that response, so `disconnect-signal.ts` keeps one listener and one signal per response. It checks `result.cancelled` before the cache step and throws the error of §5.7: a cancelled result reports `complete: true` (complete ⇔ no `stopReason`, `search-completeness.ts`), so without the check it would cache a truncated set.

### 5.7 What a cancelled search answers

The client is gone, so the answer is for logs and metrics only. NDJSON is unchanged: its stream is already closed.

- **JSON: `499`.** `SearchCancelledError` becomes an `HttpException` with status 499, the "client closed request" status nginx and Envoy log, logged at warn with no stack. `LoggingInterceptor` logged every handler error at error level, 4xx included; it now logs an `HttpException` below 500 at warn (found in the Task 3 review). The exception filter passes an `HttpException`'s status through (read, `http-exception.filter.ts:51`) and the metrics interceptor records `res.statusCode` (read, `metrics.interceptor.ts:47`), so a disconnect counts as a 4xx, not a server error. Rejected: `500` (every disconnect would read as a server fault and raise the error rate), `408` (it means the server timed the client out, the reverse of what happened), `503` (it tells a retrying client the server is unavailable).
- **GraphQL: an error with code `CLIENT_CLOSED_REQUEST`.** The exception filter rethrows GraphQL errors to Apollo (read, `http-exception.filter.ts:33-36`), and Apollo sets the HTTP status of an executed operation itself, so a status cannot be chosen there. The resolver throws a `GraphQLError` with `extensions.code: 'CLIENT_CLOSED_REQUEST'`, logged as a warning, after the `cancelled` check of §5.6, so nothing is cached. `formatError` (`graphql-security.ts`) masks every other resolver `GraphQLError` as `INTERNAL_SERVER_ERROR` and logs it at error level, so it keeps this code as it is (found while implementing Task 3).

### 5.8 The MCP server

The `CallToolRequestSchema` handler takes `(request, extra)` and passes `extra.signal` to `runJobSearch`, which sets it on its axios request. The SDK aborts it on `notifications/cancelled` and when the transport closes (read, `@modelcontextprotocol/sdk` 1.32.2 `shared/protocol.js`). An aborted call returns the tool's usual error result. The API then sees the connection close and stops by §5.5.

## 6. Test plan

Tests first: each row fails on today's code, then passes.

| # | Where | Test |
| --- | --- | --- |
| T1 | `apps/api/src/jobs/__tests__/fanout-pool.spec.ts` | An abort aborts the parked scrapes at once, with no other pool event. |
| T2 | same | After `close()`, an abort changes nothing and leaves no listener. |
| T3 | `jobs.service.fanout-fairness.spec.ts` | A caller who leaves while every started scrape is parked on a cooling host ends the fan-out at the disconnect, not at the cool-down; nothing is sent to that host after the disconnect. |
| T4 | `jobs.service.multi-location.spec.ts` | A working source starts no further location after the caller leaves. |
| T5 | `jobs.controller.ndjson.spec.ts` | A client close before the end line aborts the search signal and stops the heartbeat; a close after the end line does not. |
| T6 | `jobs.controller` JSON spec (new or existing) | A response closed unfinished aborts the search, answers 499 and caches nothing (the metrics interceptor records an `HttpException`'s status, read); a normal response does not abort. |
| T7 | `jobs.resolver.spec.ts` | A cancelled result is not cached and ends in a GraphQL error with code `CLIENT_CLOSED_REQUEST`; a closed request aborts the search. |
| T8 | `apps/mcp/__tests__/` | An aborted `extra.signal` aborts the API request; the tool returns its error result. |
| T9 | baseline | Type check, `test:core`, `test:scripts`, `lint:docs`. |

## 7. Risks

- **A disconnect that is not one.** A proxy that closes the upstream connection early would now cancel the search. In the deployment Assay reaches the API through its Service with no proxy, and the MCP route's timeout (360 s) is above the MCP server's (330 s) (read, home-cluster `httproute.yaml.j2`, `helmrelease.yaml.j2`).
- **Wider `isCancelled` migration.** About 29 uses in 10 files change in Phase 1. Mechanical, and type-checked.
- **499 is not an IANA status.** Clients never see it; only logs and metrics do. Grouped by class it reads as 4xx, which is the intent. Node's `STATUS_CODES` has no text for it, so the filter's body falls back to the exception's own message.
