# Tasks: 10008 — Fairness in the search fan-out

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10008 |
| Status       | done |
| Last updated | 2026-12-05 |

Acceptance for each task is its rows in the test plan of [the spec](spec.md), §6. Each task is one commit, reviewed before it lands. Tasks 2 to 10 build the default of spec §4.5, which Q-148 chose on 2026-12-05. The prototype branch `worktree-agent-afaea62423d477143` (`030afc38`) was a reference only, never merged, and was removed once the spec was done.

- [x] Task 1: Spec folder 10008, Q-148 in `docs/questions.md` with the owner's decisions (a) to (d), index and log rows
- [x] Task 2: The limiter reports queued, granted (every grant), dropped and released to a watcher from the scrape context, emitted from `acquire`, `grant`, `drop` and the release function; `crawlAcquireOptions` passes it; grants unchanged (§5.1; T1, T2, and T3 without the robots join)
- [x] Task 3: A caller that joins a pending robots.txt fetch reports queued, then dropped when it settles; a background refresh runs with no watcher (§5.2; T3's robots rows)
- [x] Task 4: The pool parks a scrape that has waited with no slot for `EVER_JOBS_FANOUT_PARK_AFTER_MS`, under the one derived rule and the cap `EVER_JOBS_FANOUT_MAX_STARTED`; the growing join; the two settings and the end-of-search log line (§5.3; T4 to T6, T13)
- [x] Task 5: The stops with sources parked: deadline, job ceiling, and a disconnected caller polled at every pool event with its parked scrapes aborted (§5.3; T7)
- [x] Task 6: Paging sources, late events after a finish, two searches at once, multi-location mode, including the disconnect abort of a parked multi-location source, which Task 5 wired for the single-location path only (§5.3; T8 to T10)
- [x] Task 7: The Task 7 measurement re-run with the T11 assertions at d = 1 s and d = 0.1 s: no-delay with parking off and on, with-delay with parking on and off; numbers to `docs/log.md`, reported to the owner (§2; T11)
- [x] Task 8: `docs/CRAWL_POLICY.md` §12, the search docs' fan-out section, `.env.example`, deviations rows (§5.4)
- [x] Task 9: Whole-change review on a second model, the full baseline (T12)
- [x] Task 10: Owner steps: push, CI green, the home-cluster session told that the starvation item before `respect` is closed; spec done
