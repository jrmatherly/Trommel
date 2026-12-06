# Plan: 10012 — No work after the fan-out for a caller who has gone

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10012 |
| Status       | done |
| Last updated | 2026-12-06 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase A of [plan 7](../../../docs/plans/completed/2026-12-06-plan-7-audit-follow-ups.md). Two code changes, tests first, each reviewed before it lands. No plugin, contract or wire field changes; `/analyze` gains the 499 status `/search` already has.

## Phases

| Phase | Tasks | What it leaves | Needs the owner |
| --- | --- | --- | --- |
| 1 | Task 2 | Liveness probes stop when the caller goes, on JSON, CSV and NDJSON | Commit |
| 2 | Task 3 | `/analyze` stops when its caller goes and answers 499 | Commit, push, release |

## Risks

- Combining the deadline with the caller's signal must keep the deadline for a caller who stays (spec T4).
- Moving `/analyze` from `searchJobs` to `searchJobsWithDiagnostics` changes what four test files mock; plan 7 Task A3 lists them.
