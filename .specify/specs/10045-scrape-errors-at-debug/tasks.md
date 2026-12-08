# Tasks: 10045 — Plugins' errors during a scrape log at debug

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10045 |
| Status       | done |
| Last updated | 2026-12-08 |

- [x] T1 — Red tests: the logger inside and outside a scrape, no leak between concurrent scrapes, `error(msg)` and `error(msg, stack)`, debug off; the two plugins' token failure; the fan-out's `unknown` line; the registration guard. Record the before measurement.
- [x] T2 — `ScrapeAwareLogger`, `main.ts`, the two plugins, the guard. Accept: T1 green; `test:core`; the two plugins' suites.
- [x] T3 — Records: upgrade guide, deviations, index, log; the after measurement in spec §5. Accept: type check, `test:core`, `test:scripts`, `lint:docs`.
