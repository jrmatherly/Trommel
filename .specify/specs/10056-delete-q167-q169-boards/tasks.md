# Tasks: 10056 — delete startupjobs, elixirjobs and larajobs

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10056 |
| Status       | done |
| Last updated | 2026-12-10 |

- [x] T1 — Red: validation rejects the three names; `RETIREMENTS` is pinned to `{}`. Shown failing at `45ccca15e`.
- [x] T2 — Delete the packages, `Site` values, registrations, CLI imports, category defaults, market tag, baseline lines and `jest.mock` lines; `RETIREMENTS` empty; the logger test on himalayas. Accept: T1 green; type check; `test:core`; `test:scripts`; the touched suites; `generate:mcp-sources` leaves no diff.
- [x] T3 — Records; Q-167, Q-168 and Q-169 done; spec done. Accept: `lint:docs`; the search finds only the mentions spec §3.4 keeps.
