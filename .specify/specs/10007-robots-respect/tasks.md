# Tasks: 10007 — Make robots.txt `respect` workable

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10007 |
| Status       | in progress |
| Last updated | 2026-12-05 |

Acceptance for each task is its rows in the test plan of [the spec](spec.md), §5. Each task is one commit, reviewed before it lands.

- [x] Task 1: Spec folder 10007, Q-146 and Q-147 researched and decided (B and D), index, log and register rows
- [x] Task 2: The 24 h cache and the TTL warning (§4.3; T8)
- [x] Task 3: Unreachable → disallow by default, the last good copy up to 30 days (§4.4; T9, T10)
- [x] Task 4: The `robots_disallowed` reason, the crawl-code map, the refusal helpers, the multi-location stop, the actionable set, a completeness test, and the reason lists of §4.5 (§4.1; T1, T5)
- [x] Task 5: Robots refusals neutral in `exec`, thrown and resolved, whatever `countRefusals` says; the metric status; the detail of a refusal by policy (§4.1, §4.4; T2 to T4)
- [x] Task 6: Softy and SimplifyJobs report `robots_disallowed`; a test per board for the five that robots.txt disallows (§4.1; T6)
- [x] Task 7: The fan-out measurement at 1 s and scaled, in production order, behind `EVER_JOBS_MEASURE_CRAWL_DELAY=1`, numbers to `docs/log.md`, reported to the owner with the starvation result (§4.2; T7)
- [x] Task 8: `docs/CRAWL_POLICY.md` §12 and its two `RobotsDisallowedError` → `blocked` rows (the error table and Softy's fallback table), `docs/CRAWLER.md`, `.env.example`, Spec 10005 §4.4's deadline row, deviations rows, audit register (§4.5)
- [x] Task 9: Whole-change review on a second model, the full baseline (T11)
- [ ] Task 10: Owner steps: push, CI green, the home-cluster session told of the new defaults and the deadline to set, the Assay session told of the new reason; spec done
