# Spec 10045 — Plugins' errors during a scrape log at debug

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10045 |
| Status       | done |
| Area         | `apps/api` (`logging/`, `main.ts`), `source-francetravail`, `source-navjobs`, `scripts/__tests__/plugin-registration.spec.ts` |
| Last updated | 2026-12-08 |

Plan 11 Phase 9, decision G3 ([plan](../../../docs/plans/completed/2026-12-08-plan-11-after-0-9-0.md); evidence in [findings](../../../docs/plans/completed/2026-12-08-plan-11-findings.md) §3). Line references are **read** at `b36511baf`.

## 1. Problem

About 1,948 plugins catch their own failure, call `this.logger.error(...)`, and return a diagnostic. Since Spec 10044 the fan-out logs that diagnostic once, at the level its reason needs (`apps/api/src/jobs/source-log-level.ts`). The plugin's own line still prints at ERROR, on every search: home-cluster saw `[JoobleService] Jooble scrape error: Rate-limit slot … not granted within 2000ms` at ERROR after the 0.10.0 deploy, for a refusal our own pacing designed (`docs/log.md` run 46). An operator's ERROR log is still mostly plugin noise.

## 2. Decisions

- **Mechanism.** `ScrapeAwareLogger extends ConsoleLogger` in `apps/api/src/logging/scrape-aware-logger.ts`, passed as `NestFactory.create(AppModule, { logger: new ScrapeAwareLogger({ logLevels }) })` in `main.ts`, with `logLevels` from `resolveLogLevels(process.env)` (Spec 10030; unset keeps every level, as today).
- **Why it reaches every plugin.** `NestFactory.create` installs the instance with `Logger.overrideLogger`. A `Logger` from `@nestjs/common` resolves `Logger.staticInstanceRef` at each call (`logger.service.js`, `get localInstance()`), so every plugin's `new Logger(...)`, including one created at import time, logs through it. The scrape is known from `getScrapeContext()?.site` (`@ever-jobs/common`), set for each scrape by `runWithScrapeContext` in `JobsService.scrapeOne` (and for the liveness probe, `jobs.controller.ts:1140`, site `liveness-http`, whose plugin logs no errors today) and carried by `AsyncLocalStorage` across `await`, timers and `setImmediate`.
- **What it demotes.** Every `error` call while a scrape context with a `site` is in scope is printed at debug, with its context and its stack when there is one. `logger.error(msg)` arrives as `(msg, undefined, context)` and `logger.error(msg, stack)` as `(msg, stack, context)`; `getContextAndStackAndMessagesToPrint` (Nest 11) parses both, so no stray `undefined` is printed. With debug off, the call prints nothing.
- **What stays at error.** Anything outside a scrape context: the fan-out's own lines (Spec 10044's row line for `unknown`, `bad_input`, 5xx and wiring bugs; `fan-out worker failed`), boot, HTTP and every other module. `HttpClient` and `BrowserPool` log no errors inside a scrape today. `fatal` is not demoted.
- **Unchanged.** Plugin `warn`, `log` and `debug` lines; the CLI (it uses `JobsService` with its own logger and prints only error and warn, `apps/cli/src/main.ts:7`); the MCP server (an HTTP client of the API).
- **Two plugins that report only through their error line.** `source-francetravail` (`francetravail.service.ts:73`) and `source-navjobs` (`navjobs.service.ts:45`) log a failed access-token fetch and return an empty response with no diagnostic, so the fan-out would read `empty` (debug) and the failure would vanish. They return `fetch_error` with the detail `no access token`, which the fan-out logs at error (second review of Spec 10044). A review scan found no other plugin that logs an error and returns an empty response without a diagnostic. One narrow case remains: Dice's and SimplyHired's Playwright fallbacks log an error and return no jobs, and when their API and HTML steps returned zero jobs without an error, the search reads `empty`. Production has no browser (plan 11 P1), so the fallback refuses early with `browser_unavailable`; the case is left as it is.
- **Registration check.** No manifest field names the backend a delegating plugin hands its search to (it is `registry.getScraper(Site.X)` in code, 784 plugin files), so a startup check has nothing to read; at runtime the miss is a `not_registered` row the fan-out logs at error. To catch it before a release, `scripts/__tests__/plugin-registration.spec.ts` asserts that every `getScraper(Site.X)` target in the plugins' `src/` is declared by a plugin in `ALL_SOURCE_MODULES` and is not retired. The declaration is matched as `@SourcePlugin({ site: Site.X`; the three plugins that name their site through a constant (inhire, jobsbylevel, simplifyjobs) are not matched, so a delegation to one fails the check, the safe direction (none exists today).
- **Rejected:** a codemod over the plugins' catch blocks (findings §3): it edits about 1,948 upstream files, so later ports would conflict, and its "final failure" rule misses the catches that log and `break`.
- **Rollback.** Revert the commit. Until then, `LOG_LEVEL=debug` (or unset) shows the demoted lines.

## 3. Test plan

Shown failing at `b36511baf` first:
- `apps/api/src/logging/__tests__/scrape-aware-logger.spec.ts`, with the logger installed through `Logger.overrideLogger` and a plugin-style `new Logger('X')`:
  - `logger.error` inside `runWithScrapeContext({ site })` prints at debug, not error; outside it prints at error;
  - two concurrent scrapes, one inside a context and one outside, do not leak context across `await` and `setTimeout`;
  - `logger.error(msg)` prints `msg` with no `undefined`, and `logger.error(msg, stack)` prints the stack;
  - with `logLevels` without debug, a demoted call prints nothing;
- the francetravail and navjobs token failures return `fetch_error` `no access token`;
- the fan-out still logs one error line for an `unknown` failure while the plugin's own line is at debug.

A guard, not fail-first (the tree is correct today): every `getScraper(Site.*)` target is registered and not retired; shown failing by temporarily pointing one target at a retired site.

**Measure:** ERROR lines for one search with mocked failing sources whose scrapers log through `new Logger(...).error`, before and after, recorded in §5.

Then the type check, `test:core`, `test:scripts`, `lint:docs`, and the francetravail and navjobs suites.

## 4. Records

`docs/UPGRADE_GUIDE.md` 0.11.0, a `deviations.md` row (the API's logger; the two plugins' diagnostics), `docs/index.md`, `docs/log.md`.

## 5. Measurement

ERROR lines for one search, from `jobs.service.scrape-errors.spec.ts`: five plugin-style sources (one ok; three that log their failure at error and return `rate_limited`, `blocked` (403) and `fetch_error` (503); one that throws a `TypeError`), run once with Nest's `ConsoleLogger` installed (what the API used at `b36511baf`) and once with `ScrapeAwareLogger`:

| | Before | After |
| --- | --- | --- |
| ERROR lines | 5: the three plugins' own lines, the fan-out's `fetch_error` and `unknown` lines | 2: the fan-out's `fetch_error - HTTP 503` and `unknown` lines |

The `rate_limited` and `blocked` sources are at warn through the fan-out (Spec 10044); their plugins' lines are at debug.
