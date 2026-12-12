# Plan: 10064 — API small fixes and Dice's `expiresAt` on by default

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10064 |
| Status       | done |
| Last updated | 2026-12-11 |

The step-by-step plan is plan 16 P4 ([plan](../../../docs/plans/completed/2026-12-11-plan-16-after-0-13-2.md)). One commit: the API fixes and the Dice default share their docs, and each half is small.

Packages touched: `apps/api` and `packages/plugins/source-dice`. Risk: low. The cache-key change costs one miss per search after each deploy.
