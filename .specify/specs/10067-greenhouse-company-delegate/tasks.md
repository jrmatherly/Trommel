# Tasks: 10067 — Greenhouse company plugins delegate to the shared plugin

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10067 |
| Status       | in progress |
| Last updated | 2026-12-11 |

- [x] T1 — Trims: red, fix, the shared plugin and the 26 delegating suites green; commit.
- [x] T2 — Stripe fixture and spec; snapshot script and seed (806 keys, 2,265 rows: every fixture job; each plugin's one board URL); identity spec green on the old code, run time logged; commit before any rewrite.
- [x] T3a — Old scaffolder and what only it serves removed; skill points at the delegating generator; deviations row; commit.
- [x] T3b — Generator converted mode, tests first, unconverted output byte-identical; commit.
- [x] T3c — Codemod and shape list, tests first; dry run counts as expected; `--write`; identity spec, `test:scripts`, type check, slice and the 26 green; reviews; docs; commit.
- [x] T4 — Host: red, one scripted replace, checks; own commit.
- [ ] T5 — Tell Assay (ids kept; `datePosted` date-only first publication; 26 company names; nothing reaches it while the full sync is off).
