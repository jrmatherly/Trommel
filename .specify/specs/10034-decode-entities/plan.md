# Plan: 10034 — decode HTML entities once in short job fields

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10034 |
| Status       | draft |
| Last updated | 2026-12-08 |

The outline of [the spec](spec.md)'s work: plan 10 Phase 4. Commits:

1. `docs(spec-10034): decode HTML entities once in short job fields`.
2. `fix(common): decode HTML entities once in short job fields`: `entities` 9 installed, the Jest exception, tests shown failing first, `decodeHtmlEntities` and `normalizeJobPost`, the plugin slices, the bundle check; records.

Risk: a plugin suite that pins a partly decoded string; the slices find it.
