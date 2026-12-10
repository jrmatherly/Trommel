# Plan: 10057 — the breaker's failed-probe warn through the warn window

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10057 |
| Status       | done |
| Last updated | 2026-12-10 |

One commit: the failing tests (the probe-failure warn has no site in context; two failed probes print two warns), then the one-line context wrap and the records.

Packages touched: `packages/plugin` (the breaker and a new spec), `apps/api` (a test only).

Risk: low. The context exists only for one synchronous `logger.warn` call; the breaker's state machine is untouched.
