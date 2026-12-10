# Plan: 10058 — fix the Dependabot alerts on zod and @graphql-tools/utils

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10058 |
| Status       | done |
| Last updated | 2026-12-10 |

The step-by-step plan is [plan 14](../../../docs/plans/completed/2026-12-10-plan-14-dependency-alerts.md). It lands in one commit: the floors test (red), the three `package.json` values and the regenerated lockfile (green), the schema cases, and the records. Both images are smoke-tested before the commit.

Packages touched: the root and `apps/mcp` manifests, `package-lock.json`, `scripts/__tests__`, and a test in `packages/models`. No source file changes.

Risk: low to medium. zod is a major version, but the one file that uses it passes its spec under 4.6.7 (measured on a scratch copy), and its one behaviour change (two timestamp forms now rejected) reaches only tests. `@graphql-tools/utils` moves two patch releases and brings `@whatwg-node/promise-helpers` 2.x, which only the API's GraphQL smoke exercises.
