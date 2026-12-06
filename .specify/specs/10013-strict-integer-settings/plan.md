# Plan: 10013 — Integer settings refuse a bad value at boot

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10013 |
| Status       | done |
| Last updated | 2026-12-06 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Task C2 of [plan 7](../../../docs/plans/completed/2026-12-06-plan-7-audit-follow-ups.md). One commit: `checkInt` takes a minimum, six settings are checked, the dead `store.maxRows` key goes, tests first.

## Risks

- A deployment that sets one of the six to a bad value no longer starts. The home cluster sets none (spec §4).
