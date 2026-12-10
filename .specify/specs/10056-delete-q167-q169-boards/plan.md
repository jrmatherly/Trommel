# Plan: 10056 — delete startupjobs, elixirjobs and larajobs

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10056 |
| Status       | done |
| Last updated | 2026-12-10 |

One commit, `refactor!: delete startupjobs, elixirjobs and larajobs`: the failing tests (validation rejects the three; `RETIREMENTS` is `{}`), then the deletion, the logger test on a live board and the records.

Risk: low. Spec 10049 built the seam this relies on, and no test outside `retired-sources.spec.ts` named the three as retired.
