# Plan: 10061 — CI: block on the plugin unit suites and build the MCP image

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10061 |
| Status       | done |
| Last updated | 2026-12-11 |

The step-by-step plan is plan 16 P1 ([plan](../../../docs/plans/completed/2026-12-11-plan-16-after-0-13-2.md)). One commit on `develop`.

Files touched: `.github/workflows/ci.yml`, `scripts/__tests__/ci-workflow.spec.ts`, `scripts/__tests__/plugin-registration.spec.ts`, `docs/CI.md`, `docs/questions.md`.

Risk: low in code, real in effect: from this commit a red plugin suite blocks every run and every release. The shards were green on the newest `develop` run before the change.
