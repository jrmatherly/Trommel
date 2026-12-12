# Plan: 10066 — US board parsing: SimplyHired remote and location, USAJobs job type, three service specs

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10066 |
| Status       | done |
| Last updated | 2026-12-11 |

The step-by-step plan is plan 16 P6 ([plan](../../../docs/plans/completed/2026-12-11-plan-16-after-0-13-2.md)). One commit.

Packages touched: `source-simplyhired`, `source-usajobs` (code); `source-talroo`, `source-themuse` (tests only). Risk: low. SimplyHired marks fewer jobs remote, which is the fix; a consumer that counted on page-text remote flags sees `false` instead.
