# Plan: 10063 — Search outcome and duration metrics

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10063 |
| Status       | done |
| Last updated | 2026-12-11 |

The step-by-step plan is plan 16 P3 ([plan](../../../docs/plans/completed/2026-12-11-plan-16-after-0-13-2.md)). One commit on `develop`.

Packages touched: `apps/api` (metrics service and jobs controller) and their tests. Risk: low. The metrics are additive; the one behaviour to protect is that each search is counted exactly once.
