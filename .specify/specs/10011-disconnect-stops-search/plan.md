# Plan: 10011 — A search stops working when its caller goes

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10011 |
| Status       | draft |
| Last updated | 2026-12-06 |

The outline of [the spec](spec.md)'s work. Two code commits, one per phase, tests first (each test row fails, then the change makes it pass), each reviewed before it lands. No plugin, contract or wire field changes; Phase 2 adds the `499` status for a cancelled JSON search and the `CLIENT_CLOSED_REQUEST` error code for a cancelled GraphQL search (spec §5.7, which records why: a 500 would count disconnects as server errors, and Apollo, not the filter, sets a GraphQL response's status).

## Phases

| Phase | Tasks | What it leaves | Needs the owner |
| --- | --- | --- | --- |
| A. Decision | 1 | Q-152 decided, this folder, index and log rows | yes: Q-152 (decided 2026-12-06) |
| B. NDJSON (A+) | 2 | The search signal, the pool listener and `close()`, the per-location check, the NDJSON close handler, the corrected comment; tests T1 to T5 | no |
| C. JSON, GraphQL, MCP (C+) | 3 | The JSON and GraphQL abort, the resolver's `cancelled` check, the `499` answer (JSON) and the `CLIENT_CLOSED_REQUEST` error (GraphQL), the MCP signal; tests T6 to T8 | no |
| D. Docs and review | 4 | The API changelog lines (499, `CLIENT_CLOSED_REQUEST`, the MCP cancel), the deviations row, a review on a second model, the baseline T9 | no |
| E. Push and release | 5 | On `origin` with CI green; a release when the owner asks | yes: the push, the release |

## Packages touched

| Package | Files | Upstream's? |
| --- | --- | --- |
| `apps/api` | `src/jobs/fanout-pool.ts`, `src/jobs/jobs.service.ts`, `src/jobs/jobs.controller.ts`, `src/jobs/jobs.resolver.ts`, their specs under `src/jobs/__tests__/` | yes: deviations row |
| `apps/mcp` | `src/index.ts`, `src/tools.ts`, a spec under `__tests__/` | yes: deviations row |

## Risks

The spec's §7. Phase 1 alone fixes the case Assay's sync hits; Phase 2 can land in a later release.
