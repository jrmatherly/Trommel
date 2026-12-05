# Tasks: 10006 — First-deploy fixes

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10006 |
| Status       | done |
| Last updated | 2026-12-05 |

Acceptance for each task is its row in the test plan of [the spec](spec.md), §5.

- [x] Task 1: Spec folder 10006
- [x] Task 2: `assertEnv` refuses a `REDIS_URL` that does not parse, without printing it (§4.1)
- [x] Task 3: A time limit on cache reads and writes, fail-fast client options, Redis errors logged (§4.2)
- [x] Task 4: The crawler identifies itself as Trommel, with a page for site operators (§4.3; Q-143 answered, option E)
- [x] Task 5: Real source ids in the MCP guide, and a test that holds them (§4.4)
- [x] Task 6: `setupSteps`, the version literals test and the IPv6 tracker (§4.5)
- [x] Task 7: The audit register and Spec 10005 §4.4 brought up to date (§4.6)
- [x] Task 8: Whole-change review, the baseline, both images rebuilt and re-measured
- [x] Task 9: Owner steps: push, CI green, hand back to Spec 10005 Task 12 for the `v0.1.0` tag, spec done (§6); the cache rows were re-measured on the published image with Spec 10005 Task 12 Step 5 (success path; failure timings arm64 only)
