# Plan: 10033 — market tags for the regional boards; company boards stay global

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10033 |
| Status       | draft |
| Last updated | 2026-12-08 |

The outline of [the spec](spec.md)'s work: plan 10 Phase 3 as ruled. Commits:

1. `docs(spec-10033): market tags for the regional boards; company boards stay global`.
2. `feat: market tags for the regional boards, and the wiring script tags a new company plugin`: tests shown failing first, then the 24 tags, `scripts/propose-source-markets.ts`, `wireTail`'s fifth file, the shrunk baseline; records.

Risk: `wireTail`'s new anchor must be the `SOURCE_MARKETS` closing line only.
