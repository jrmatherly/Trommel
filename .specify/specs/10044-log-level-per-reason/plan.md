# Plan: 10044 — One log level per failure reason

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10044 |
| Status       | done |
| Last updated | 2026-12-08 |

One commit, `feat: one log level per failure reason`: the failing tests and the before measurement, then `source-log-level.ts` (the table, the repeat gate, the summary), its call in `noteSource`, the demotions, the setting in `configuration.ts` and `env-check.ts`, then the records.

Risk: an operator check that reads an info line now at debug (`found N jobs`) stops matching; the upgrade guide names it, and home-cluster is told at the 0.11.0 deploy. The repeat gate hides a recurring failure's later lines at debug for up to the window; the summary still names the site on every search.
