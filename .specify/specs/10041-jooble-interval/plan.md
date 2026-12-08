# Plan: 10041 — Jooble's interval

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10041 |
| Status       | done |
| Last updated | 2026-12-08 |

One commit, `feat: pace Jooble to its quota`: the failing tests, then the manifest, the robots exemption, the breaker rule and the US tag, then the records. Risk: the robots exemption applies wherever an operator sets a queue wait shorter than the interval; those deployments asked for refusals over waits, so the exemption keeps a page from being refused by our own robots fetch.
