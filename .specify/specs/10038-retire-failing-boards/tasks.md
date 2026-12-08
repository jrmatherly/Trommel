# Tasks: 10038 — retire boards that cannot return jobs

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10038 |
| Status       | done |
| Last updated | 2026-12-08 |

- [x] T1 — Red tests: the retired list and the discovery log line. Accept: both fail at `ac713e2b3`.
- [x] T2 — `RETIREMENTS` entries and `@deprecated` notes. Accept: the T1 tests pass.
- [x] T3 — MCP list (`index.ts`, `tools.ts`, `npm run generate:mcp-sources`), `tool_manifest.json`, `.env.example`, README. Accept: MCP tests and `test:scripts` pass.
- [x] T4 — Records: changelog, guide (32 boards), deviations row, index, log; spec done. Accept: type check, `test:core`, `lint:docs`.
