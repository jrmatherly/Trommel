# Tasks: 10008 — Fairness in the search fan-out

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10008 |
| Status       | draft |
| Last updated | 2026-12-05 |

Acceptance for each task is its rows in the test plan of [the spec](spec.md), §6. Each task is one commit, reviewed before it lands. Tasks 2 to 8 are for the default of spec §4.4 and wait for Q-148.

- [ ] Task 1: Spec folder 10008, Q-148 in `docs/questions.md` with the owner's decision, index and log rows
- [ ] Task 2: The limiter notifies a watcher from the scrape context when a request is queued, leaves the queue and is released; `crawlAcquireOptions` passes it; grants unchanged (§5.1; T1 to T3)
- [ ] Task 3: The pool parks a scrape with requests queued and none granted for `EVER_JOBS_FANOUT_PARK_AFTER_MS`, starts a worker on park and retires one on unpark; the end-of-search log line (§5.2; T4 to T6)
- [ ] Task 4: The stops with sources parked (deadline, cancellation, job ceiling) and multi-location mode (§5.2; T7, T9)
- [ ] Task 5: The Task 7 measurement re-run with the T8 assertions at d = 1 s and d = 0.1 s, with parking on and off; numbers to `docs/log.md`, reported to the owner (§2; T8)
- [ ] Task 6: `docs/CRAWL_POLICY.md` §12, the search docs' fan-out section, `.env.example`, deviations rows (§5.3)
- [ ] Task 7: Whole-change review on a second model, the full baseline (T10)
- [ ] Task 8: Owner steps: push, CI green, the home-cluster session told that the starvation item before `respect` is closed; spec done
