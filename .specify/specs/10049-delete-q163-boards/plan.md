# Plan: 10049 — delete the boards Q-163 retired

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10049 |
| Status       | done |
| Last updated | 2026-12-08 |

One commit, `refactor!: delete the seven boards Q-163 retired`: the failing validation test, then the test seam in `retired-sources.ts`, the converted retired-path tests, the deletion and the records.

Risk: the seam is module state. Every test that sets it restores it in `afterEach`, and production never calls it.
