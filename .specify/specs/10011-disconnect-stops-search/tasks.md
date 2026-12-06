# Tasks: 10011 — A search stops working when its caller goes

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10011 |
| Status       | in progress |
| Last updated | 2026-12-06 |

- [x] Task 1: Q-152 decided (A+ then C+, B declined) in `docs/questions.md`, the spec folder, index and log rows
- [x] Task 2: Phase 1 (A+): `SearchRunOptions.signal` replaces `isCancelled` (callers and specs migrated), the pool's abort listener and `close()`, the per-location check, the NDJSON close handler (writer, heartbeat, signal), the corrected comment at `jobs.controller.ts:884-887`; tests T1 to T5 first (§5.1 to §5.4, §6)
- [x] Task 3: Phase 2 (C+): the JSON route and the GraphQL resolver abort on an unfinished `res` `close`, the resolver checks `result.cancelled`, a cancelled JSON search answers 499 and a cancelled GraphQL search ends in a `CLIENT_CLOSED_REQUEST` error, the MCP server passes `extra.signal`; tests T6 to T8 first (§5.5 to §5.8, §6)
- [x] Task 4: Docs (the API changelog lines for 499, `CLIENT_CLOSED_REQUEST` and the MCP cancel; the deviations row), a review on a second model, the baseline T9
- [ ] Task 5: Owner steps: push, CI green; spec done; a release when the owner asks
