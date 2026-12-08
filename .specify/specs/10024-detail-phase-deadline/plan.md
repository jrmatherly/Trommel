# Plan: 10024 — Detail phases end before the search's deadline

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10024 |
| Status       | done |
| Last updated | 2026-12-08 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase 3 of [plan 9](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md). Commits in this order:

1. The spec (`docs(spec-10024): detail phases end before the search's deadline`), with Q-158's note, its `docs/index.md` row and `docs/log.md` entry.
2. `fix: detail phases end before the search's deadline`: `ScrapeContext.deadlineAt` and `detailTimeBudgetMs` in `@ever-jobs/common`; `deadlineAt` on both `scrapeOne` paths in `apps/api`; the four detail phases take their budget from the helper; tests; the records (Specs 10018 to 10021 §4, `docs/PERFORMANCE_TUNING.md`, `docs/UPGRADE_GUIDE.md` 0.8.0, the deviations row); spec done.

Each step's tests are run before its code is written and shown failing (helper tests on `3169993bc`; the `apps/api` tests with the helper in place but `deadlineAt` not set; the plugin tests with `deadlineAt` set but the plugins on their fixed 45 s), then committed with the code in one commit: the helper's tests import exports that do not exist before it, so a tests-only commit would fail the type check (AGENTS.md §8 wants each commit green).

Packages touched: `@ever-jobs/common`, `apps/api`, `source-dice`, `source-wellfound`, `source-simplifyjobs`, `source-jobsbylevel`.

## Risks

- A later location, or a source that starts late in a crowded fan-out, may now get a budget of 0 and return only list data where it used to be cut. That is the intended trade: list jobs instead of nothing.
- `deadlineAt` is wall-clock (`Date.now()`); each plugin passes its runtime clock, which is `Date.now()` in production. A test that fakes one but not the other gets an inconsistent budget; the tests fake both or set the deadline on the plugin's clock.
- The margin (5 s) is fixed. A last fetch started just before the window ends is cancelled by the budget signal, so 5 s is ample for the plugin to return; a list phase that itself overruns the deadline is not covered (non-goal).
