# Tasks: 10029 — Dice `expiresAt` from the job page, behind `DICE_SEND_EXPIRES_AT`

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10029 |
| Status       | draft |
| Last updated | 2026-12-08 |

- [x] Task 1: The spec folder; `validThrough` measured against the dated fixtures and the search capture (spec §2); index and log rows; Q-160 records the owner's decision and the order. Accepted when `npm run lint:docs` passes.
- [ ] Task 2: Tests of spec §6 written and shown failing on the spec commit.
- [ ] Task 3: `DICE_SEND_EXPIRES_AT_ENV`, `diceSendExpiresAt`, `DiceDetail.expiresAt`, `parseDiceDetail` and `applyDetail` (spec §3). Accepted when the Dice suites pass and the type check exits 0.
- [ ] Task 4: Records (`API_CHANGELOG.md`, `UPGRADE_GUIDE.md`, `.env.example`, deviations row 86); spec done.
- Later: production on after Assay `v0.3.16` is live; then flip the default or remove the setting (plan, "Later").
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, the Dice suites.
