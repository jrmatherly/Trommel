# Tasks: 10057 — the breaker's failed-probe warn through the warn window

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10057 |
| Status       | done |
| Last updated | 2026-12-10 |

- [x] T1 — Red: the `half-open → open` warn carries its site in the scrape context; two failed probes within the window print one warn and one debug. Shown failing at `3a7378782`; the guards (another site, a window of 0, a second trip, `forceOpen`, `MAX_SITES`) pass before and after.
- [x] T2 — Log the `half-open → open (probe failure)` warn inside `runWithScrapeContext({ site }, …)`. Accept: T1 green; the existing breaker specs unchanged; type check; `test:core`; `test:scripts`; the touched suites.
- [x] T3 — Records: log, index, deviations rows, README, `.env.example`, `UPGRADE_GUIDE.md`; spec done. Accept: `lint:docs`.
