# Plan: 10029 — Dice `expiresAt` from the job page, behind `DICE_SEND_EXPIRES_AT`

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10029 |
| Status       | draft |
| Last updated | 2026-12-08 |

The outline of [the spec](spec.md)'s work. Commits in this order:

1. The spec (`docs(spec-10029): Dice expiresAt behind DICE_SEND_EXPIRES_AT`), with its `docs/index.md` row, `docs/log.md` entry and Q-160's decision.
2. `feat(plugin/source-dice): send expiresAt behind DICE_SEND_EXPIRES_AT`: `dice.constants.ts` (the variable's name), `dice.detail.ts` (`parseDiceDetail` reads `validThrough` through `toExpiresAt`, `diceSendExpiresAt`, `applyDetail`); tests; the records (`API_CHANGELOG.md` and `UPGRADE_GUIDE.md` Unreleased, `.env.example`, deviations row 86); spec done.

The tests are written first and run on the spec commit, and shown failing, then committed with the code: they import `diceSendExpiresAt`, which does not exist before it, so a tests-only commit would fail the type check (AGENTS.md §8 wants each commit green).

Packages touched: `@ever-jobs/source-dice`.

## Later

- After Assay reports `v0.3.16` live: set `DICE_SEND_EXPIRES_AT=true` in production (an operator step, not a code change).
- After that has run a release cycle (Assay's gate G12, a week's measurement, expects no Trommel change): flip the default to on, or remove the setting, in a small spec.

## Risks

- Turned on before Assay `v0.3.16`: Assay's column flips between a date and null run to run (Q-160). The default is off and the guide says so.
- A cached expiry can be stale by up to 7 days for a refreshed posting (spec §3.3). Accepted.
