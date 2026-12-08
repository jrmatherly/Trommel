# Tasks: 10024 — Detail phases end before the search's deadline

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10024 |
| Status       | done |
| Last updated | 2026-12-08 |

- [x] Task 1 (plan 9 Phase 3, Step 1): The spec folder; Q-158 resolved as B; index and log rows; the line references re-checked at `3169993bc`
- [x] Task 2 (Step 2): `ScrapeContext.deadlineAt` and `detailTimeBudgetMs` in `@ever-jobs/common`; tests (no context, infinite deadline, remaining time minus the margin, floored at 0, a nested context inherits it) shown failing first
- [x] Task 3 (Step 3): `deadlineAt` on both `scrapeOne` paths; tests in `jobs.service.crawl.spec.ts` (the context carries it) and `jobs.service.multi-location.spec.ts` (a third location's detail window shrinks and its list jobs survive at a 120 s deadline, fake clock) shown failing first
- [x] Task 4 (Step 4): Dice, Wellfound, SimplifyJobs and JobsByLevel take their budget from the helper with their runtime's `now()`; one test each (a near deadline gives a smaller budget; a budget of 0 fetches nothing and a cached detail still applies) shown failing first
- [x] Task 5 (Step 5): Records: Specs 10018 to 10021 §4, `docs/PERFORMANCE_TUNING.md`, `docs/UPGRADE_GUIDE.md` 0.8.0, the deviations row; `npm run test:core`; spec done
- [x] Task 6 (review, 2026-12-08): JobsByLevel's filter path skips an uncached candidate once the read budget is spent, the window has closed or a read was refused, instead of stopping, so later cached candidates count; no diagnostic for the skips (§2.3); the Dice, Wellfound, Simplify and Level detail log lines end with `(window <ms> ms)`; tests (a deadline inside the margin, a read cut off by the window, a read budget spent mid-feed) shown failing first; the older doc fixes in Q-154, Q-156, the Spec 10023 index row, `PERFORMANCE_TUNING.md` and `CRAWL_POLICY.md`
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, `npm run test:core`, the four plugins' suites and the touched `@ever-jobs/common` suites.
