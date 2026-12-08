# Plan: 10026 — Remove `EVER_JOBS_EMPTY_SEARCH=allow`

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10026 |
| Status       | done |
| Last updated | 2026-12-08 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase 5 of [plan 9](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md). Commits in this order:

1. The spec (`docs(spec-10026): remove EVER_JOBS_EMPTY_SEARCH=allow`), with its `docs/index.md` row and `docs/log.md` entry.
2. `feat(api)!: remove EVER_JOBS_EMPTY_SEARCH=allow`: `assertEnv` refuses `allow` naming its removal; `search.emptySelection` and the early return in `assertSelectsSources` go; the two comments; tests; the records (`API_CHANGELOG.md`, `UPGRADE_GUIDE.md` 0.8.0, `.env.example`, deviations row 79, Spec 10014 §3, Q-154, `AGENTS.md` §7, `CLAUDE.md`, plan 9 Phase 5); spec done.

The tests are written first, run on `1955c8ca6` plus the spec commit and shown failing, then committed with the code in one commit (AGENTS.md §8 wants each commit green).

Packages touched: `apps/api` only.

## Risks

- **Breaking for an operator who set `allow`:** the server does not boot. Intended (spec §2): the boot message says what to do. Production never set it (plan 9 E6).
- A caller that still sends no selector keeps getting the 400 it already gets under the default; nothing changes for it.
