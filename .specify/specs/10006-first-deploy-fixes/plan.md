# Plan: 10006 — First-deploy fixes

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10006 |
| Status       | done |
| Last updated | 2026-12-05 |
| Plan         | [docs/plans/completed/2026-12-04-plan-6-first-deploy-fixes.md](../../../docs/plans/completed/2026-12-04-plan-6-first-deploy-fixes.md) |

The implementation plan is [`docs/plans/completed/2026-12-04-plan-6-first-deploy-fixes.md`](../../../docs/plans/completed/2026-12-04-plan-6-first-deploy-fixes.md). It holds the tasks in landing order, each task's files, checks and commit, what is left out and what is unproven. This file is the outline of [the spec](spec.md)'s work.

## Phases

| Phase | Tasks | What it leaves | Needs the owner |
| --- | --- | --- | --- |
| A. Redis | 2, 3 | A boot check for `REDIS_URL`, and a cache that costs time and never a hang | no |
| B. Identity and guide | 4, 5 | The fork's own crawler identity, and an MCP guide with real source ids | no (Q-143 answered: option E) |
| C. Tests and records | 6, 7 | Two script tests that hold what they say, the IPv6 tracker, and the register up to date | no |
| D. Review | 8 | One whole-change review, the baseline, both images rebuilt and re-measured | no |
| E. Push and hand back | 9 | The changes on `origin` with CI green, ready for Spec 10005's tag of `v0.1.0`; the spec closed | yes, each push |

Tasks 2 and 3 both edit `env-check.ts` and its spec, so they land in order. Tasks 4, 5 and 6 touch separate files and could land in any order; they land one at a time because each adds to `docs/upstream-review/deviations.md` and `docs/log.md`. Task 7 lands after the code, because it marks the rows the code fixed.

## Files touched

| Area | Files |
| --- | --- |
| Boot check | `apps/api/src/config/env-check.ts` and its spec |
| Cache | `apps/api/src/cache/cache.module.ts`, `cache.service.ts`, their specs, the metrics service for one counter |
| Crawler identity | `packages/common/src/http/crawl/defaults.ts`, `robots.ts`, a new `docs/CRAWLER.md`, `README.md`, `docs/CRAWL_POLICY.md`, the WTTJ and RemoteOK plugin constants, and the crawl specs and golden fixture that type the default User-Agent in |
| MCP guide | `apps/mcp/src/index.ts`, `scripts/__tests__/mcp-sources.spec.ts` |
| Script tests | `scripts/__tests__/ci-workflow.spec.ts`, `scripts/__tests__/release-workflow.spec.ts` |
| Tracker | `apps/api/src/auth/gql-throttler.guard.ts` and its spec |
| Records | `docs/plans/completed/2026-12-03-audit-findings.md`, `.specify/specs/10005-release/spec.md` §4.4, `docs/DEPLOYMENT.md`, `docs/upstream-review/deviations.md`, `docs/log.md`, `docs/index.md`, `docs/questions.md` |

`env-check.ts` is the fork's own file. The cache files, `defaults.ts`, `robots.ts`, the README, the two plugin constants, `apps/mcp/src/index.ts`, `ci-workflow.spec.ts` and the throttler guard are upstream's, so each change is a deviations row.

## How it is run

The same way as plans 1 to 5: one implementer per task, a review of each task's diff before the next lands, one whole-change review, one fix wave. Commits go on `develop`, only when the owner asks.

## Risks

See the spec's §7.
