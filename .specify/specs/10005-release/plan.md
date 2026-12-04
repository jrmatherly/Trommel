# Plan: 10005 — Release

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10005 |
| Status       | accepted |
| Last updated | 2026-12-04 |
| Plan         | [docs/plans/2026-12-04-plan-5-release.md](../../../docs/plans/2026-12-04-plan-5-release.md) |

The implementation plan is [`docs/plans/2026-12-04-plan-5-release.md`](../../../docs/plans/2026-12-04-plan-5-release.md). It holds the tasks in landing order, each task's files, checks and commit, what is left out and what is unproven. This file is the outline of [the spec](spec.md)'s work.

## Phases

| Phase | Tasks | What it leaves | Needs the owner |
| --- | --- | --- | --- |
| A. Code | 2 to 6 | Bearer support in the API and the three MCP fixes, each with tests | no |
| B. Workflows | 7 to 9 | `ci.yml` with no upstream dependency, `release-image.yml`, and upstream's two workflows gone | no |
| C. Contract | 10, 11 | The four measurements and §4.4 of the spec filled in | no |
| D. Release | 12 | The repository pushed, `v0.1.0` published, the published images measured | yes, each step |
| E. Close-out | 13 | The spec marked done and the plan moved to `docs/plans/completed/` | no |

Phases A and B are independent of each other. C needs A, because the images it measures must carry the Bearer and MCP changes. D needs everything before it.

## Files touched

| Area | Files |
| --- | --- |
| API auth | `apps/api/src/auth/api-key.guard.ts`, `gql-throttler.guard.ts`, `docs-gate.ts`, `include-raw-access.ts`, a new resolver file beside them, and their specs under `apps/api/src/auth/__tests__/` |
| API docs | The OpenAPI config in `apps/api/src/`, `tool_manifest.json`, `README.md`, `docs/DEPLOYMENT.md` |
| MCP server | `apps/mcp/src/index.ts`, `apps/mcp/src/tools.ts`, their specs, `apps/mcp/README.md` |
| Workflows | `.github/workflows/ci.yml`, a new `release-image.yml`, a new `.github/scripts/check-release.sh`; `docker-build-publish.yml` and `deploy-do-prod.yml` removed |
| Script tests | `scripts/__tests__/ci-workflow.spec.ts`, `shipped-defaults.spec.ts`, a new spec for the release workflow, a new spec for the MCP source list |
| Records | `docs/upstream-review/deviations.md`, `docs/CI.md`, `docs/log.md`, `docs/index.md`, `docs/questions.md`, `docs/plans/2026-12-03-audit-findings.md` |

All of the API auth and MCP files are upstream's, so each change is a deviation row.

## Decisions left to the plan

- **Where the MCP source list comes from.** Generated at build time from the `Site` enum, or read from the API at call time. Settled by prototyping both against the drift test in the spec's §4.3.
- **Which URL forms the Redis measurement tries.** At least `redis://default:<password>@host:6379` and `redis://:<password>@host:6379`.

## How it is run

The same way as plans 1 to 4: one implementer per task, a review of each task's diff before the next lands, one whole-change review, one fix wave. Commits go on `develop`, only when the owner asks.

## Risks

See the spec's §7. One more for the run itself: Phase D cannot be rehearsed. The release workflow's first real run is the `v0.1.0` tag, so Task 8 builds both images locally with the workflow's own arguments first.
