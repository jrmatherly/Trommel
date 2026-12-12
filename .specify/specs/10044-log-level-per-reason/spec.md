# Spec 10044 — One log level per failure reason

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10044 |
| Status       | done |
| Area         | `apps/api` (`jobs/`, `config/`), `packages/common` (`HttpClient` retry line), `packages/models` (`isRateLimitText`) |
| Last updated | 2026-12-08 |

Plan 11 Phase 8, decision G2 ([plan](../../../docs/plans/completed/2026-12-08-plan-11-after-0-9-0.md); evidence in [findings](../../../docs/plans/completed/2026-12-08-plan-11-findings.md) §3). Line references are **read** at `5cb50e5b5`; G2's line numbers predate Phases 4 to 7 and are replaced by these.

## 1. Problem

An operator's ERROR log should show only what needs action. Today a search logs at a level chosen by where the outcome surfaced, not by what it means:
- `scrapeOne`'s catch logs `<site> search failed` at error for every thrown failure that is not a breaker skip, a deadline abort or a robots refusal (`jobs.service.ts:1860`), so a 403 and a parser bug look alike.
- A plugin that catches its own error and returns a diagnostic (most of them) reaches no fan-out line at all; only its own `logger.error` reports it (Phase 9 deals with those lines).
- Every source logs `Starting search for` and `found N jobs` at info (`:1805,1831`), and every retry attempt logs at warn (`http-client.ts:1618`), so a fan-out of hundreds of sources writes hundreds of info lines and any retrying host a warn per attempt.
- The same source failing the same way logs the same line on every search, every 15 minutes.

## 2. Scope

- A reason-to-level table in `apps/api/src/jobs/source-log-level.ts`. No plugin reads it.
- One line per selected source whose row maps to warn or error, at that level, logged where the per-source rows are settled (`noteSource`, the one place both the single-location and the multi-location paths pass through).
- A repeat window, `EVER_JOBS_LOG_REPEAT_MINUTES`.
- One info summary line per search.
- Demotions to debug listed in §3.5.

Non-goals: the response's scrape diagnostics, `problemSources` and `completeness` are unchanged; no plugin file changes; the plugins' own `logger.error` lines (Phase 9); the CLI's output (it prints only error and warn and gains nothing to print).

## 3. Contracts

### 3.1 Reason to level

| Reason | Level | Why |
| --- | --- | --- |
| `ok`, `empty`, `circuit_open` | debug | Expected outcomes; the breaker logs its own transitions. |
| `not_registered`, detail in `NAMED_UNREGISTERED_DETAILS` (retired, disabled, outside markets, missing credentials, a named site not registered; `isNamedUnregisteredRow`) | debug | An operator's or a client's choice, already reported in the response. |
| `not_registered`, any other detail (a delegating plugin cannot resolve its backend, Spec 1680) | error | A wiring bug. |
| `robots_disallowed`, `robots_unreachable` | warn | The site's rule or availability; nothing in Trommel is wrong. |
| `blocked` (401, 403, 407, captcha) | warn | The site refuses us. |
| `rate_limited` (our own pacing, Jooble's interval, a host cool-down) | warn | |
| `fetch_error` whose detail reads as a rate limit (`\b429\b`, "too many requests", "rate limit"; a 429 arrives as `fetch_error`, `scrape-diagnostics.dto.ts:308`) | warn | |
| `timeout`, `partial`, `browser_unavailable` | warn | |
| `fetch_error` otherwise (5xx, network) | error | |
| `bad_input` (a dead board's 404) | error | |
| `unknown` (a parser bug) | error | |

The table is a `Record<ScrapeReason, …>`, so a new reason does not compile until it has a level.

A row the fan-out stopped (deadline skip or abandon, job ceiling, caller gone) logs at debug whatever its reason: the search already logs one aggregate warn per bound (`jobs.service.ts:1239-1273`), and the row is not a failure of the source. In a multi-location search this is decided per location row, from its outcome (`deadlineSkipped`, `deadlineAborted`, `callerGone`, a `FanoutDeadlineError`, or `notAttempted` after the source refused an earlier location, which Spec 1700 already warns about once): a location that ran and failed keeps its level even when a later location of the same source was cut (review findings, 2026-12-08).

The 429 test is `isRateLimitText`, exported from `@ever-jobs/models` beside `refusalFromScrapeError`, which uses the same pattern.

If the fan-out worker itself fails (`fan-out worker failed`, still at error), a source it never settled in a single-location search has no result and logs `<site>: unknown` at error too: it needs action. A multi-location source it never settled has no row, as before this spec, so only the worker line reports it.

### 3.2 The per-source line

`<site>: <reason>`, then ` @ <location>` for a multi-location row, then ` - <detail>` when the row has a detail. Logged by `JobsService`'s logger. A source with several locations logs one line per location row; the repeat key is (site, reason, level), so the second location failing the same way in the same search is already a repeat at debug.

### 3.3 Repeats

`EVER_JOBS_LOG_REPEAT_MINUTES` (whole number, default 60). The first warn or error line for a (site, reason, level) is logged at its level; the same (site, reason, level) again within the window is logged at debug, and the window restarts only when a line is logged at its level again. `0` logs every line at its level and keeps no state. The level is in the key because a 429 (warn) and a 5xx (error) are both `fetch_error`: a 429 must not hide a later 5xx. The state is per process, at most one entry per (site, reason, level).

A value that is not a whole number from 0 to 10080 (a week) stops the boot through `assertEnv`'s problems list (`apps/api/src/config/env-check.ts`), as `EVER_JOBS_MARKETS` does. `configuration.ts` reads it as `logRepeatMinutes`.

### 3.4 The summary line

One `log` (info) line per search that selected at least one source, before `Total aggregated jobs`:

```
Search outcome: <n> rows - <reason> <count>, ... [; act on: <site> (<reason>), ... [+<k> more]]
```

- `<n>` and the counts cover every row in the response's `perSource` (the same rows as the diagnostics summary's `by_reason`); reasons are ordered by count, highest first, then by name.
- Rows that are not a selected source (a bad `companyDomain:`, a location over the cap, keyword-skipped and named not-registered sites) are counted but never named under "act on".
- "act on" lists, in fan-out order, each site whose row this search logged at warn or error under §3.1, repeats included, at most 10, each once with its first such reason; `+<k> more` counts the rest. Omitted when there are none.

Example: `Search outcome: 6 rows - ok 3, blocked 1, empty 1, unknown 1; act on: dice (blocked), foo (unknown)`.

### 3.5 Demoted to debug

- `Starting search for <site> (...)` and `<site>: found N jobs` (`jobs.service.ts:1805,1831`);
- `scrapeOne`'s catch lines: `skipped (circuit open)`, `aborted at the search deadline`, `refused by robots.txt` and `<site> search failed` (`:1850-1860`). §3.2's line carries the level now; these keep their text at debug for tracing;
- the selection lines for a named site that is retired, outside the markets or missing credentials (`:837,843,851`), which §3.1 puts at debug;
- `HttpClient`'s per-attempt `failed <status>, retry i/n in <ms>` line (`http-client.ts:1618`). The give-up line (`Retry-After … exceeds maxRetryAfterMs`, `:1601`) stays at warn.

Unchanged: the aggregate bound warns, `Incomplete crawl`, `fan-out worker failed` (error), crawl-policy and include_raw warnings.

## 4. Test plan

Shown failing at `5cb50e5b5` first, in `apps/api/src/jobs/__tests__/jobs.service.log-levels.spec.ts` (harness as `jobs.service.credentials.spec.ts`) and the config suites:
- each reason in §3.1 logs `<site>: <reason>` at its level, and nothing above debug for the debug reasons; a named `not_registered` row is debug and a wiring one is error; a 429 `fetch_error` is warn and a 503 one is error;
- the second identical (site, reason) within the window goes to debug, but a 503 after a 429 from the same site stays at error;
- a location not attempted after the source refused an earlier one logs no row line above debug; with `logRepeatMinutes` 0 both are at their level; after the window it is at its level again;
- a stopped (deadline-aborted) source logs no warn or error row line, with `stopReason` `deadline` (a guard: the base logged no row lines, so it passes there too; on the base the deadline-abort warn made it fail);
- in a multi-location search, a location that threw keeps its error line, `@ <location>` included, when a later location was cut at the deadline;
- one summary line per search, in §3.4's format;
- `Starting search for` and `found N jobs` are at debug, and `scrapeOne`'s catch lines are not at warn or error;
- `HttpClient`'s retry line is at debug and not at warn, and the give-up line (`exceeds maxRetryAfterMs`) is at warn;
- `assertEnv` refuses `EVER_JOBS_LOG_REPEAT_MINUTES` of `-1`, `1.5`, `abc` and `10081`, and accepts `0` and `60`; `configuration()` reads `logRepeatMinutes` (default 60).

**Measure:** lines by level for one search in the log-levels suite with mocked sources (six sources: two ok, one empty, one 403, one 503, one parser error thrown), before and after, recorded in §6.

Then the type check, `test:core`, `test:scripts`, `lint:docs`, and `packages/common`'s HTTP suites. `@ever-jobs/common` changes (one log level), so the plugin suites are left to CI.

## 5. Records

`docs/UPGRADE_GUIDE.md` 0.11.0 (unreleased), `.env.example` and washplant's `trommel.env.example` (`EVER_JOBS_LOG_REPEAT_MINUTES`), `docs/index.md`, `docs/log.md`, a `deviations.md` row (upstream code in `jobs.service.ts` and `http-client.ts` changes level). No API change, so no `API_CHANGELOG.md` entry.

Operators: the per-site `found N jobs` lines move to debug. A check that reads them (the 24 h checks name `builtin: found N jobs`) needs `LOG_LEVEL=debug` or the summary's counts.

## 6. Measurement

Lines by level for one search, from the measurement test in `jobs.service.log-levels.spec.ts` (six mocked sources: two ok, one empty, one 403 thrown, one 503 thrown, one `TypeError` thrown). Before, the suite ran against `5cb50e5b5`'s `JobsService` and `HttpClient` with a stub `source-log-level.ts`:

| Level | Before (`5cb50e5b5`) | After |
| --- | --- | --- |
| error | 3 (`search failed` for the 403, the 503 and the `TypeError`) | 2 (`fetch_error` for the 503, `unknown` for the `TypeError`) |
| warn | 0 | 1 (`blocked` for the 403) |
| info | 11 (6 `Starting search for`, 3 `found N jobs`, 2 others) | 3 (`Search outcome:`, `Total aggregated jobs`, 1 other) |
| debug | 0 | 12 (6 start, 3 found, 3 catch lines) |

The 403 moved from error to warn, and info fell from 11 lines to 3, independent of the number of sources.
