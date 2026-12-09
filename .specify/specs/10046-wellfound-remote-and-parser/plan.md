# Plan: 10046 — Wellfound's remote locations; the location parser

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10046 |
| Status       | done |
| Last updated | 2026-12-08 |

One commit, `feat: wellfound remote countries and two location-parser fixes`: the failing tests, then the parser's dash-tail and ZIP rules and Wellfound's accepted remote names, then the plugin slices and the records.

Risk: the parser is shared by 1,004 plugin packages, so a label shape their fixtures hold can change. The slices show every changed expectation; each is judged against C2 before it is accepted. `dedupKey` changes once for the affected jobs; Assay is told at 0.11.0.
