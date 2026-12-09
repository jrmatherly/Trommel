# Tasks: 10049 — delete the boards Q-163 retired

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10049 |
| Status       | done |
| Last updated | 2026-12-08 |

- [x] T1 — Red: validation rejects the seven names.
- [x] T2 — `setRetirementsForTesting` and `retirementOf`; `RETIREMENTS` empty; the retired-path tests use the fixture. Accept: `packages/plugin` suites; the converted `apps/api` suites.
- [x] T3 — Delete the packages, registrations, CLI imports, category defaults, market tags, baseline lines, `.env.example` lines and README paragraph. Accept: T1 green; type check; `test:core`; `test:scripts`; MCP tests; `generate:mcp-sources` leaves no diff.
- [x] T4 — Records; Q-163 done; spec done. Accept: `lint:docs`; the search finds only the mentions spec §3.3 keeps.
