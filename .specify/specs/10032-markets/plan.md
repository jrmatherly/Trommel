# Plan: 10032 — `EVER_JOBS_MARKETS` selects the boards a deployment serves

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10032 |
| Status       | draft |
| Last updated | 2026-12-08 |

The outline of [the spec](spec.md)'s work: plan 10 Phase 2. Commits in this order:

1. `docs(spec-10032): EVER_JOBS_MARKETS selects the boards a deployment serves`: this folder, Q-161, the index row, the log entry.
2. `feat: EVER_JOBS_MARKETS selects the boards a deployment serves`: tests shown failing first, then `COUNTRY_ISO2`, `source-markets.ts`, discovery, `notRegisteredDetail`, the per-request check, config, `assertEnv`, cache keys, `/health`, the registration check and its baseline; the fifth registration place in the rules; records.

Risks: the selection loop runs for every search, so the per-request check must stay a map lookup per site; the baseline must be generated, not hand-written; the precedence of the three `not_registered` details must hold.
