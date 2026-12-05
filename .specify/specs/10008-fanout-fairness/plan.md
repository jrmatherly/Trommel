# Plan: 10008 — Fairness in the search fan-out

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10008 |
| Status       | done |
| Last updated | 2026-12-05 |

This is the outline of [the spec](spec.md)'s work, in landing order, for the default of its §4.5 (B2 revised), which Q-148 chose on 2026-12-05. Each phase ends in a check, and each task is one commit with an independent read-only review before it. Tests come first in each task: the spec's test row fails, then the change makes it pass.

A prototype of B2 lived on branch `worktree-agent-afaea62423d477143` (commit `030afc38`); the branch and its worktree were removed on 2026-12-05 once the spec was done, and its numbers are kept in spec §4.3. It is a reference for the harness changes and the numbers of spec §4.3. It is not merged or cherry-picked: its limiter contract and its pool ledger are the ones spec §5 replaces, and it has no cap.

## Phases

| Phase | Tasks | What it leaves | Needs the owner |
| --- | --- | --- | --- |
| A. Decision | 1 | The spec folder, Q-148 in `docs/questions.md`, index and log rows | yes: Q-148 (a) to (d) |
| B. Waiting is reported | 2, 3 | The limiter reports queued, granted, dropped and released to a watcher from the scrape context; a joined robots.txt fetch reports as waiting; grants unchanged | no |
| C. Pool | 4, 5, 6 | A waiting scrape parks under the derived rule and the cap; the deadline, cancellation (parked scrapes aborted) and the job ceiling hold with sources parked; paging, late events, two searches and multi-location covered | no |
| D. Acceptance | 7 | The Task 7 measurement re-run against the bound of T11, numbers in `docs/log.md` | yes: the numbers |
| E. Docs and review | 8, 9 | Operator docs, deviations rows, one whole-change review, the baseline | no |
| F. Push | 10 | The changes on `origin` with CI green; the home-cluster session told that the starvation item is closed | yes, the push |

## Packages touched

| Package | Files | Upstream's? |
| --- | --- | --- |
| `@ever-jobs/common` | `src/http/crawl/host-limiter.ts` (four events, from `acquire`, `grant`, `drop` and the release function), `src/http/crawl/robots.ts` (the joined fetch reports), `src/http/crawl/types.ts` (one field on `ScrapeContext`, one on the acquire options), `src/http/http-client.ts` (`crawlAcquireOptions` passes the watcher) | yes: deviations rows |
| `apps/api` | `src/jobs/jobs.service.ts` (the pool, `scrapeOne`'s context, `scrapeSiteAcrossLocations`), the two settings in `src/config/`, a new spec file, assertions in the measurement spec | yes: deviations row |
| docs | `docs/CRAWL_POLICY.md` §12, the search docs' fan-out section, `.env.example`, `docs/questions.md`, `docs/log.md`, `docs/index.md`, `docs/upstream-review/deviations.md` | — |

No plugin changes. No change to `@ever-jobs/models`, `@ever-jobs/plugin` or the wire.

## Risks

- **Pool state.** The prototype kept a ledger of workers started on park and retired on unpark. A late event or a source that parks once per page can make such a ledger drift, and a stall leaves holes in `results`. The spec replaces it with one derived rule (§5.3): counts of started, finished and parked, per-scrape state deleted at finish, late events ignored. T6 and T8 assert it.
- **The stops with sources parked.** The deadline's abort reaches a parked scrape through its signal, as today. Cancellation is polled only before a start today, so Task 5 adds the poll at each pool event and the abort of parked scrapes. T7 asserts all three stops.
- **The cap.** It bounds live scrapes and, once reached, brings back the wait it was meant to remove (spec §7). The default is the owner's decision (c); the end-of-search log line says when it stopped a start.
- **The threshold.** Measured in the prototype (spec §4.3): 50 and 100 ms park a healthy search heavily, 1000 ms fails the acceptance bound, 250 ms is the lowest value that does neither. It is a setting.
- **The limiter and the robots cache are upstream's files.** Four call sites and a field are small, and each upstream port that touches `host-limiter.ts` or `robots.ts` has to keep them. The deviations rows say so.
- **Waits the pool cannot see.** The retry back-off sleep and a plugin's own waits still hold a worker (spec §7, with the bound). Out of scope.
- **The pool is larger than first drafted.** About 75 lines in the prototype, before the cap and the cancellation path.
- **The acceptance run uses stubs.** As in Spec 10007, stub answer times stand in for the real hosts'.
