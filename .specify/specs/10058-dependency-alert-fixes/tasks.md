# Tasks: 10058 — fix the Dependabot alerts on zod and @graphql-tools/utils

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10058 |
| Status       | draft |
| Last updated | 2026-12-10 |

- [ ] T1 — Red: `scripts/__tests__/security-floors.spec.ts` fails on zod 3.25.76 and `@graphql-tools/utils` 12.0.0 at `f76964dcc`.
- [ ] T2 — zod `^4.6.6` (root and `apps/mcp`), `overrides` `@graphql-tools/utils` 12.0.2, `protobufjs` 7.6.6 in range, lockfile regenerated. Two cases pin zod 4's timestamp offsets in the schema spec. Accept: T1 green; the schema spec; `packages/plugins/dedup-hybrid/`; type check; `test:core`; `test:scripts`; `npm audit` 5 high and none for the fixed packages.
- [ ] T3 — Both images: API `/health` and GraphQL `{ __typename }`; MCP `/health` and a JSON-RPC `initialize` with the token, 401 without it.
- [ ] T4 — Records: log, index rows to done, deviations rows (`package-lock.json`, `overrides`); spec done. Accept: `lint:docs`.
