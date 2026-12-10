# Spec 10057 — the breaker's failed-probe warn through the warn window

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10057 |
| Status       | done |
| Area         | `packages/plugin/src/circuit-breaker/circuit-breaker.service.ts`; tests in `packages/plugin` and `apps/api/src/logging` |
| Last updated | 2026-12-10 |

Plan 13 Phase 2, decision W4 ([plan](../../../docs/plans/completed/2026-12-10-plan-13-after-0-12-0.md)). It extends [Spec 10051](../10051-plugin-warns-once-per-window/spec.md)'s warn window to one line of the circuit breaker. Line references are **read** at `3a7378782`.

## 1. Problem

On 0.12.0 every production search prints about four WARN lines `circuit <site>: half-open → open (probe failure)`, one each for glassdoor, greenjobsboard, indeed and themuse (`docs/log.md` run 83). The breaker's default policy opens after 5 failures and probes after a 30 s cooldown (`packages/models/src/interfaces/circuit-breaker.interface.ts:117-118`). With a search about every 15 minutes, every search of a tripped site is a probe, so while a site stays down the line is the same text every time.

`CircuitBreakerService.onFailure` logs it (`circuit-breaker.service.ts:565`) after `await fn()` settles. `JobsService` opens the scrape context only inside `dispatch` (`apps/api/src/jobs/jobs.service.ts:1835`), the function `circuitBreaker.wrap(site, dispatch)` runs (`:1854`). The breaker's line is therefore outside any scrape context, `ScrapeAwareLogger.warn` sees no site, and Spec 10051's window does not apply: every copy prints at warn.

0.12.0's 24 h report has not arrived; its per-search count of these lines will be recorded under plan 13 Phase G when it does. Run 83's figure (about 4 per search) is the one this spec cites.

## 2. Scope

- The `half-open → open (probe failure)` warn is logged inside `runWithScrapeContext({ site }, …)` from `@ever-jobs/common`. `packages/plugin` already depends on `@ever-jobs/common` (`readCrawlPolicyEnv`), so no new package edge. The API's `ScrapeAwareLogger` then prints the first copy per (site, logger context, message) at warn and repeats within `EVER_JOBS_LOG_REPEAT_MINUTES` (default 60; 0 prints every copy) at debug.
- One one-line code comment says why the context is there.

## 3. Decisions

### 3.1 What stays outside the context

| Line | Level | Why it stays outside |
| --- | --- | --- |
| `circuit <site>: closed → open (N consecutive failures)` (`:572`) | warn | Fires only from `closed`, so once per trip, never once per search. In the window, a site that recovers and trips again within the window would print its second trip at debug: the key is not cleared when the breaker closes, and the window can be up to 10,080 minutes. |
| `forceOpen: <site>` (`:479`) | warn | An operator action, printed every time. |
| `MAX_SITES (…) reached` (`:509`) | error | `ScrapeAwareLogger.error` prints an error inside a scrape context at debug (Spec 10045). |
| `circuit <site>: half-open → closed (probe success)` (`:539`) | log | Not a warn; the window does not apply. Untouched. |

### 3.2 Why the line is safe to fold

The trip still prints, the first failed probe in each window prints, the breaker's state is on `GET /api/sources/health`, and the circuit-state gauge in `metrics` is unchanged. A repeat within the window still prints at debug. The window runs from the last copy printed at warn, so a site that stays down prints the line at warn about once per window. The logger does not clear the key when the breaker closes: after a recovery and a re-trip inside the window, the next failed probe prints at debug, and the re-trip's `closed → open` line, which prints every time, is the operator's signal.

### 3.3 Cost of the context

`runWithScrapeContext` with no parent context creates a proxy pin, which is an empty object (`packages/common/src/http/crawl/proxy-selector.ts:78-80`), and the context lives only for the synchronous `logger.warn` call. Inside a parent request or scrape context it merges with it, as every nested scrape context does; the breaker's `site` replaces a parent's for that one call. No caller runs the breaker inside a scrape context today (`jobs.service.ts` wraps `dispatch` from outside its context).

### 3.4 Alternative, not taken

The breaker could keep its own last-warned time per entry and log repeats at debug for the same setting. That is a second window to maintain; it was to be used only if a test showed the context wrong outside a search. None did.

## 4. Non-goals

- When the breaker opens, how long it stays open, how many probes it allows: unchanged.
- Why glassdoor, greenjobsboard, indeed and themuse fail every probe (0 jobs in all 96 searches, run 83): stays under Q-166's default.
- The CLI: it binds no circuit breaker (`apps/cli` imports no `CircuitBreakerModule`, and `JobsService` takes the interceptor as `@Optional`), so it never printed this line.

## 5. Contracts

No API, GraphQL, MCP or settings change. Logs only: the `half-open → open (probe failure)` line repeated within the window prints at debug instead of warn. `EVER_JOBS_LOG_REPEAT_MINUTES=0` restores every copy at warn.

## 6. Test plan

- `packages/plugin/src/circuit-breaker/__tests__/circuit-breaker.log-context.spec.ts`: `getScrapeContext()?.site` is the site inside the `half-open → open` warn (failed before the change), and unset for `closed → open`, `forceOpen` and the `MAX_SITES` error.
- `apps/api/src/logging/__tests__/scrape-aware-logger.spec.ts`, a real `CircuitBreakerService` under the installed logger: two failed probes on one site within the window print one warn and one debug (failed before the change). Guards that passed before and after: a different site prints at warn; a window of 0 prints both at warn; trip, recover and trip again inside the window prints both `closed → open` lines at warn; `forceOpen` and the `MAX_SITES` error print every time.
- The existing breaker specs pass unchanged.

## 7. Records

`docs/log.md`, `docs/index.md`, a `docs/upstream-review/deviations.md` row (the breaker is upstream code) and the Spec 10051 row amended, the `EVER_JOBS_LOG_REPEAT_MINUTES` row in the README settings table and its comment in `.env.example`, `docs/UPGRADE_GUIDE.md` 0.13.0. `docs/API_CHANGELOG.md` is not touched: no API contract changes.
