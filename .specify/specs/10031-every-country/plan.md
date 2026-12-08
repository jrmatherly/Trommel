# Plan: 10031 — keep every country a job is open to

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10031 |
| Status       | draft |
| Last updated | 2026-12-08 |

The outline of [the spec](spec.md)'s work: plan 10 Phase 1. Commits in this order:

1. `docs(spec-10031): keep every country a job is open to`: this folder, the index row, the log entry.
2. `fix: keep every country a job is open to`: tests shown failing first, then `location-parser.ts` (country-only key, marked entries, the merge from unmarked entries) and Himalayas (one `LocationDto` per restriction); records.

Risks: the merge must ignore marked entries everywhere it reads `locations` (implied countries, literal countries, site labels, the one-entry and remote-city branches), or `location` drifts. The prototype's 902 plugin suites showed no expectation depends on the old dedup; they run again here.
