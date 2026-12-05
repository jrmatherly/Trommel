# Plan: 10008 — Fairness in the search fan-out

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10008 |
| Status       | draft |
| Last updated | 2026-12-05 |

This is the outline of [the spec](spec.md)'s work, in landing order, for the default of its §4.4 (B2). It is redrawn if Q-148 picks another option. Each phase ends in a check, and each task is one commit with an independent read-only review before it. Tests come first in each task: the spec's test row fails, then the change makes it pass.

## Phases

| Phase | Tasks | What it leaves | Needs the owner |
| --- | --- | --- | --- |
| A. Decision | 1 | The spec folder, Q-148 in `docs/questions.md`, index and log rows | yes: Q-148 |
| B. Limiter | 2 | The limiter reports queued, left and released to a watcher from the scrape context; grants unchanged | no |
| C. Pool | 3, 4 | A waiting scrape parks and gives its worker back; the deadline, cancellation and the job ceiling hold with sources parked; multi-location covered | no |
| D. Acceptance | 5 | The Task 7 measurement re-run against the bound of T8, numbers in `docs/log.md` | yes: the numbers |
| E. Docs and review | 6, 7 | Operator docs, deviations rows, one whole-change review, the baseline | no |
| F. Push | 8 | The changes on `origin` with CI green; the home-cluster session told that the starvation item is closed | yes, the push |

## Packages touched

| Package | Files | Upstream's? |
| --- | --- | --- |
| `@ever-jobs/common` | `src/http/crawl/host-limiter.ts` (three notifications), `src/http/crawl/types.ts` (one field on `ScrapeContext`, one on the acquire options), `src/http/http-client.ts` (`crawlAcquireOptions` passes the watcher) | yes: deviations rows |
| `apps/api` | `src/jobs/jobs.service.ts` (the pool, `scrapeOne`'s context, `scrapeSiteAcrossLocations`), the setting in `src/config/`, a new spec file, assertions in the measurement spec | yes: deviations row |
| docs | `docs/CRAWL_POLICY.md` §12, the search docs' fan-out section, `.env.example`, `docs/questions.md`, `docs/log.md`, `docs/index.md`, `docs/upstream-review/deviations.md` | — |

No plugin changes. No change to `@ever-jobs/models`, `@ever-jobs/plugin` or the wire.

## Risks

- **A worker count that drifts.** A park without its unpark leaves one worker too many for the rest of the search; an unpark counted twice retires one too many and can stall the pool. Every way a waiter leaves the queue goes through the limiter's `settle`, which is where the notification sits, and T6 and T7 assert the pool ends balanced.
- **The deadline with sources parked.** The abort reaches a parked scrape through its signal, as today. The risk is a worker started after the deadline by an unpark; the worker's own checks at the top of its loop cover it, and T7 asserts it.
- **Memory is no longer O(concurrency).** Spec §7. If the owner wants a ceiling on parked scrapes, it is one more check in the park path and one setting.
- **The threshold.** Too low and sources pacing their own host park and resume on every request, which is harmless but noisy in the count; too high and each paced source holds a worker that long before it parks (in the model 250 ms adds about 0.5 s to the stub run). It is a setting.
- **The limiter is upstream's file.** Three call sites and a field are small, and each upstream port that touches `host-limiter.ts` has to keep them. The deviations row says so.
- **Plugins that wait elsewhere.** A plugin that sleeps on its own, or waits on a slow response, still holds its worker. The limiter's `maxConcurrentPerHost` bounds the second case per host. The first is against the plugin rules already.
- **The acceptance run uses stubs.** As in Spec 10007, stub answer times stand in for the real hosts'.
