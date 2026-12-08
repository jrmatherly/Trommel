# Spec 10024 — Detail phases end before the search's deadline

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10024 |
| Status       | done |
| Area         | `@ever-jobs/common` (`http/crawl/types.ts`, `http/crawl/scrape-context.ts`), `apps/api` (`jobs/jobs.service.ts`), plugins `source-dice`, `source-wellfound`, `source-simplifyjobs`, `source-jobsbylevel`, docs |
| Last updated | 2026-12-08 |

Plan 9 Phase 3 ([`docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md`](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md)), decision E4; resolves [Q-158](../../../docs/questions.md) as option B. The detail phases come from Specs [10018](../10018-dice-detail-description/spec.md) (Dice), [10019](../10019-wellfound-detail-description/spec.md) (Wellfound), [10020](../10020-simplifyjobs-detail/spec.md) (SimplifyJobs) and [10021](../10021-jobsbylevel-detail-cache/spec.md) (JobsByLevel); the scrape context from Spec 1690 §4.1; the fan-out deadline from Spec 5026; the multi-location loop from Spec 1700. Line references are **read** at `3169993bc`.

## 1. Problem

Each of the four detail phases has a fixed 45 s time budget: `DICE_DETAIL_TIME_BUDGET_MS` (`packages/plugins/source-dice/src/dice.constants.ts:62`), `WELLFOUND_DETAIL_TIME_BUDGET_MS` (`source-wellfound/src/wellfound.constants.ts:32`), `SIMPLIFYJOBS_DETAIL_TIME_BUDGET_MS` (`source-simplifyjobs/src/simplifyjobs.constants.ts:97`) and `JOBSBYLEVEL_DETAIL_TIME_BUDGET_MS` (`source-jobsbylevel/src/jobsbylevel.constants.ts:109`). Each phase starts its window at its own `now()` (`dice.detail.ts:154,157`, `wellfound.detail.ts:148,151`, `simplifyjobs.detail.ts:183,186`, `jobsbylevel.service.ts:664,666`) and knows nothing of the search's deadline.

The fan-out runs a request's `locations` one after another under one deadline (`apps/api/src/jobs/jobs.service.ts:900-901`, `runLocationLoop` at `:1503`). When the deadline passes, `withDeadline` (`:298-323`) rejects the location's scrape with `FanoutDeadlineError` and aborts its signal, and the scrape's list jobs are lost with it, not only its unfinished details. At the default 120 s deadline (`apps/api/src/config/search-config.ts:11`) a source that spends about 45 s per location on details cannot finish a third location. A low `EVER_JOBS_FANOUT_DEADLINE_MS` (under about 50 s) does the same to a single-location search: the 45 s window outlives the deadline and the scrape loses everything. 0.7.0's upgrade guide works around it by advising `*_MAX_DETAIL_FETCHES=0` for such a deadline.

## 2. Scope

### 2.1 The deadline in the scrape context

`ScrapeContext` (`packages/common/src/http/crawl/types.ts:242`) gains an optional field:

```ts
/**
 * Spec 10024 — the search's deadline, epoch milliseconds (`Date.now()` scale), when it
 * has a finite one. A detail phase reads it through `detailTimeBudgetMs`. Inherited by a
 * nested context, like every field.
 */
deadlineAt?: number;
```

`JobsService.scrapeOne` sets it from a new `ScrapeOneOptions.deadlineAt` when that is finite, on both call sites: the single-location worker (`jobs.service.ts:1170`) and each location of `runLocationLoop` (`:1563`). A search with no deadline (`search.deadlineMs` 0, so `deadlineAt` is `Infinity`) leaves the field out. A direct plugin call (CLI, tests) has no context and so no deadline.

### 2.2 The helper

In `packages/common/src/http/crawl/scrape-context.ts`, exported through the crawl index:

```ts
/** Spec 10024 — the time a detail phase keeps free before the search's deadline. */
export const DETAIL_DEADLINE_MARGIN_MS = 5_000;

/**
 * A detail phase's time budget: `maxMs`, cut to the search deadline in scope minus
 * `marginMs` when there is one, never below 0.
 */
export function detailTimeBudgetMs(maxMs: number, marginMs = DETAIL_DEADLINE_MARGIN_MS, now = Date.now()): number;
```

- No scrape context, or a context without `deadlineAt`, or a `deadlineAt` that is not finite: `maxMs`.
- Otherwise `max(0, min(maxMs, deadlineAt − now − marginMs))`.

### 2.3 The four detail phases

Each reads its budget once, when the phase opens, from `detailTimeBudgetMs(<PLUGIN>_DETAIL_TIME_BUDGET_MS, undefined, <runtime>.now())`, and uses that value where it used the constant: the window's end (`now() + budget`) and the `budgetSignal(budget)` hook. Each passes its own runtime clock (`diceDetailRuntime.now()`, `wellfoundDetailRuntime.now()`, `simplifyDetailRuntime.now()`, `jobsByLevelRuntime.now()`), which is `Date.now()` in production, so a test that replaces the clock gets a budget consistent with it. The `budgetSignal` hooks stay as they are.

The 45 s constants stay and become upper bounds. A budget of 0 fetches nothing: the window's end is its start, so the loop's first check stops it. Cached details are applied before any check of the window, as today, so they still apply at a budget of 0 (Dice, Wellfound and SimplifyJobs apply them before the fetch loop; JobsByLevel's `enrich` applies them before it opens the window, and its filter path reads the cache before it checks the window).

**JobsByLevel's filter path (review, 2026-12-08).** The feed transport's remote, location and AI-level filters judge each candidate on its listing page (Spec 1693 D-11), cached or read. When the read budget is spent, or the window has closed (time budget, scrape abort, daily mark), or a read was cut off by the window, the loop skips that uncached candidate and goes on through the feed, so a cached candidate later in the feed still counts; it used to stop at the first uncached one, which a closed window now makes common. A refusal ends the reads (Spec 10021 §4.2) and, like a closed window, skips each later uncached candidate while a cached one still counts (Spec 10021 §4.1 item 1: cached details apply after a refusal); it used to end the loop, dropping those cached candidates. The skips add **no diagnostic**: Specs 10018 to 10021 §4 say a stop on the budget, the time budget or the abort signal is not a failure, and the other three phases report a phase cut short that way as `ok` with their list jobs; a `timeout` or `partial` here would be the only one. The operator reads it in the log instead: every detail line ends with `(window <ms> ms)`, and the filter path logs `Level details: <cached> cached, <read> read, <failed> failed, <skipped> skipped (window <ms> ms)`, so a window of 0 ms tells "no time left" from "nothing to fetch".

### 2.4 What follows

- At the default 120 s deadline, a third location's detail phase shrinks to the time left minus 5 s, and its list jobs are returned.
- Under a low `EVER_JOBS_FANOUT_DEADLINE_MS` (for example 40 s), a detail phase that opens at 10 s gets 25 s, and the scrape returns before the deadline with its list jobs; at 35 s or later it fetches nothing.
- The margin leaves time for the phase's last fetch to be cancelled by the budget signal and for the plugin to build its response. It does not cover a list phase that itself runs past the deadline; that is unchanged.
- No API, response or setting changes. `*_MAX_DETAIL_FETCHES=0` still turns a detail phase off; it is no longer needed to keep a low deadline from losing list jobs.

## 3. Non-goals

- Splitting the remaining time across a request's remaining locations (Q-158 option A). Each location's phase takes what is left minus the margin; a later location may get less or nothing.
- A shared detail loop for the four plugins (JobsByLevel's shape differs; revisit at a fifth detail phase).
- A setting for the margin.
- Bounding a list phase, or any plugin other than the four, by the deadline.
- Changing the per-fetch request timeouts or JobsByLevel's per-read 20 s timeout.

## 4. Contracts

- `@ever-jobs/common`: `ScrapeContext.deadlineAt?: number`; `DETAIL_DEADLINE_MARGIN_MS = 5_000`; `detailTimeBudgetMs(maxMs, marginMs?, now?)`.
- `apps/api`: `ScrapeOneOptions.deadlineAt?: number` (private).
- Specs 10018 to 10021 §4: the 45 s time budget is an upper bound, cut by `detailTimeBudgetMs`.
- No API or response change.

## 5. Test plan

No live host; fake clocks where time matters.

- `packages/common/__tests__/crawl-detail-budget.spec.ts` (new): no context gives `maxMs`; a context without `deadlineAt`, and one with `Infinity`, give `maxMs`; a deadline 30 s away gives 25 s with the default margin, and `maxMs` when that is smaller; a passed deadline, and one inside the margin, give 0; a custom margin; a nested `runWithScrapeContext` inherits `deadlineAt`, and an inner one replaces it.
- `apps/api/src/jobs/__tests__/jobs.service.crawl.spec.ts`: the single-location scrape context carries `deadlineAt` equal to the search's start plus `search.deadlineMs` (frozen clock); with no deadline the field is absent.
- `apps/api/src/jobs/__tests__/jobs.service.multi-location.spec.ts` (fake timers, 120 s deadline): a source with a 5 s list phase and a detail phase that spends `detailTimeBudgetMs(45_000)` runs three locations; the budgets are 45 s, 45 s and 10 s, and all three locations are `ok` with their list jobs. On the code before Step 3 the third location is cut (`timeout`) and loses its jobs.
- Each plugin, one pair of tests in its service spec, where the detail phase's stub client and replaceable clock already live (`dice.service.spec.ts`, `wellfound.service.spec.ts`, `simplifyjobs.service.spec.ts`, `jobsbylevel.service.spec.ts`), run inside a real `runWithScrapeContext`: inside a scrape context whose deadline is near on the plugin's replaced clock, the `budgetSignal` hook is asked for the smaller budget; with a deadline at or inside the margin, no page is fetched and a cached detail still applies.
- The new tests fail on the code before the step that makes them pass (shown in the implementation's report).
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, `npm run test:core`, the four plugins' suites and the touched `@ever-jobs/common` suites.

## 6. Records

- Specs 10018 to 10021 §4: the 45 s time budget is an upper bound (this spec).
- `docs/PERFORMANCE_TUNING.md`: a low `EVER_JOBS_FANOUT_DEADLINE_MS` shortens the detail phases instead of losing list jobs.
- `docs/UPGRADE_GUIDE.md` 0.8.0: 0.7.0's advice to set `*_MAX_DETAIL_FETCHES=0` for a deadline under 50 s no longer applies (0.7.0's text stays).
- `docs/upstream-review/deviations.md`: extend row 75 (Spec 10008, `scrapeOne`'s context) or add a row.
- Q-158 marked done.
