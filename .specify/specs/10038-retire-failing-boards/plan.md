# Plan: 10038 — retire boards that cannot return jobs

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10038 |
| Status       | done |
| Last updated | 2026-12-08 |

One commit, `feat: retire boards that cannot return jobs`: the failing tests, the `RETIREMENTS` entries and `@deprecated` notes, the regenerated MCP ids, and the records. Risk: a client that names one of the seven gets a `not_registered` row instead of a failure; Assay names none.
