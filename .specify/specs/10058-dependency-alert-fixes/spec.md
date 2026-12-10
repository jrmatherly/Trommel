# Spec 10058 — fix the Dependabot alerts on zod and @graphql-tools/utils

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10058 |
| Status       | done |
| Area         | `package.json`, `apps/mcp/package.json`, `package-lock.json`; a test in `scripts/__tests__` |
| Last updated | 2026-12-10 |

Plan 14 ([plan](../../../docs/plans/completed/2026-12-10-plan-14-dependency-alerts.md)). Every claim below was read or measured at `f76964dcc` on 2026-12-10.

## 1. Problem

GitHub lists 16 open Dependabot alerts on `develop` (6 high, 9 moderate, 1 low). `npm audit` reported 36 (9 high, 27 moderate) at 19:20 UTC and 37 (9 high, 28 moderate) at 19:35 UTC on 2026-12-10 (a new advisory, same nine high), against the 32 (9 high, 23 moderate) accepted on 2026-12-04 as waiting on the major upgrades (`docs/log.md`, 2026-12-04). Two of the alerted packages run in production and have a fix that fits:

| Alerts | Package | Installed | Runs in production? | Fixed in |
| --- | --- | --- | --- | --- |
| #1, #9 (high), GHSA-mrhx-c7xc-m3w5 | `zod` | 3.25.76, a direct dependency of the root and of `apps/mcp` (`^3.23.0`) | **Yes.** `@modelcontextprotocol/sdk` 1.32.2 imports `zod/v4` and `zod/v4/core`, which zod 3.25.x ships, so the advisory's `$ZodArray` code runs in the MCP server when it validates requests. An array that fails validation collects one issue object per element with no cap, so a large array can exhaust memory. `/mcp` is behind its guard (a bearer `MCP_HTTP_TOKEN` off loopback) and takes bodies up to 1 MB (`apps/mcp/src/index.ts:468`). How much memory one such request costs was not measured. | 4.6.6 (the lockfile resolves 4.6.7, published 2026-10-12). Alert #1 is raised on `apps/mcp/package.json`, so that manifest must move too. The MCP SDK accepts `^3.25 \|\| ^4.0` and `exa-js` 2.29.0 accepts `^3.25.28 \|\| ^4.6.6`. zod 4.6.6 was published 2026-10-11, past Renovate's 7-day minimum. |
| #4, #8 (high), GHSA-7mx3-vvmw-hjmv, GHSA-c4qx-w738-7hr3 | `@graphql-tools/utils` | 12.0.0, pinned exactly by `@nestjs/graphql` 13.4.5 | Loaded by the API's GraphQL module. Both advisories need data merged from several sources: `mergeDeep` on subgraph results in a federation gateway, and `mergeIncrementalResult` on `@defer` payloads. Trommel runs one Apollo Server with no gateway, so neither is likely reachable (inferred, not proven). | 12.0.2, published 2026-09-30. `npm audit` offers only a major `@nestjs/graphql` upgrade, because of the exact pin. An `overrides` entry is the patch-level route. |

One dev-only alert also has a fix inside its range: #15 (low), `protobufjs` 7.6.5 → 7.6.6, under `testcontainers`.

## 2. Scope

- Root `package.json` and `apps/mcp/package.json`: `zod` `^3.23.0` → `^4.6.6`.
- Root `package.json` `overrides`: `"@graphql-tools/utils": "12.0.2"`.
- `package-lock.json`: regenerated with `npm install --package-lock-only`, then `npm update protobufjs --package-lock-only`. Measured on a copy on 2026-12-10, exactly these entries move:

  | Entry | Before | After |
  | --- | --- | --- |
  | `node_modules/zod` | 3.25.76 | 4.6.7 |
  | `node_modules/@scalar/types/node_modules/zod` | 4.6.7 | removed (deduplicated) |
  | `node_modules/@graphql-tools/utils` | 12.0.0 | 12.0.2 |
  | `node_modules/@whatwg-node/promise-helpers` | 1.3.2 | 2.0.2 (a dependency of utils 12.0.2, `^2.0.0`; published 2026-11-10) |
  | `node_modules/@whatwg-node/promise-helpers/node_modules/tslib` | — | 2.9.1 (root `tslib` stays at 2.8.1, which six `@nestjs/*` packages pin) |
  | `node_modules/protobufjs` | 7.6.5 | 7.6.6 |

  The diff also moves the `zod` range in the lockfile's root and `apps/mcp` entries, utils' `@whatwg-node/promise-helpers` range, and promise-helpers' `engines` (`node >=22.15.0`; the images run 26.14.0). Every moved version is older than Renovate's 7 days. `npm audit` after the change, measured at 19:20 UTC: 32 (5 high, 27 moderate). The 5 high are `prisma`, `@prisma/config`, `effect`, `deepmerge-ts` and `nx`. The moderate count moves with new advisories, so the acceptance is the high set and the absence of the fixed packages, not a total.
- A new test, `scripts/__tests__/security-floors.spec.ts`, fails when any copy of `zod` or `@graphql-tools/utils` in the lockfile is below its fixed version, or when either is absent. `protobufjs` moves but gets no floor: it is a low, dev-only alert, and a test pinning it would fail if `testcontainers` dropped it. It works like `prisma-versions.spec.ts`, which reads the lockfile.
- Records: this spec, its plan and tasks, the `docs/log.md` entry, `docs/index.md` rows, and the two `deviations.md` rows for `package-lock.json` and `overrides`.

## 3. Decisions

### 3.1 zod moves a major version

The only zod code in the repository is `packages/models/src/schemas/canonical-job.schema.ts`. Its schemas are parsed only in tests: `packages/models/__tests__/canonical-job.schema.spec.ts` and `packages/plugins/dedup-hybrid/__tests__/dedup-hybrid.service.spec.ts:352-367`; no source file calls them. On a scratch copy with zod 4.6.7, the file type-checks under `--strict`, and its spec passes 11 of 11. The deprecated v4 forms it uses (`z.nativeEnum`, `z.string().url()`, `z.string().datetime()`) are kept, so the file does not change.

One behaviour changes, measured on both versions: `z.string().datetime({ offset: true })` rejects an offset without a colon (`2026-12-10T12:00:00+0200`) and a time without seconds (`2026-12-10T12:00Z`), which zod 3 accepted. `+02:00`, `Z` with seconds, and the rejection of a missing offset are unchanged. `.url()` gave the same answer on both for `not-a-url`, `https://…`, `mailto:`, `http:/x` and `javascript:`. The producer, `dedup-hybrid`, writes `new Date().toISOString()` (`dedup-hybrid.service.ts:220`), which keeps its form. `apps/mcp/package.json` lists zod, but nothing in `apps/mcp/src` imports it. Its range moves with the root's so the workspace does not ask for a second copy.

### 3.2 The override, not a NestJS major

`@nestjs/graphql` 14 is a major upgrade of the GraphQL stack, part of the deferred major upgrades (DEP-3). The override moves one exact pin by two patch releases. Remove it when `@nestjs/graphql` depends on 12.0.2 or later.

### 3.3 What stays (accepted residue)

| Alerts | Package | Why it stays |
| --- | --- | --- |
| #17, #18, #19 (moderate) | `css-what` 6.2.2 via `cheerio` → `css-select` / `cheerio-select` | The risk is parsing untrusted selectors. Trommel's selectors are written in its own plugin code. The fix, 8.1.0, is outside `css-select`'s `^6.1.0` and was published 2026-12-02, inside the 7-day wait. These are the 4 moderate entries `npm audit` added since 2026-12-04. |
| #2, #5, #6, #7 (high and moderate) | `nx` 19.8.14 | Build tool, dev only. Fixed only in nx 22+, a major upgrade (DEP-3). |
| #10, #12, #13, #14 (moderate) | `glob`, `minimatch` | Dev only (nx, jest, `@nestjs/cli`). The fork's own `overrides` hold them (`"glob": "^13.0.6"`, `nx` > `minimatch` 10.2.5), so the fix is a change to those pins as well as the majors. |

The residue alerts stay open on GitHub, because each is still true. Dismissing one is an owner's choice, not part of this spec.

## 4. Non-goals

- The Prisma family (`prisma`, `@prisma/config`, `effect`, `deepmerge-ts`), which `npm audit` marks fixable inside its ranges. The lockfile holds the CLI at `@prisma/client`'s 6.19.3 on purpose (`deviations.md`, `package-lock.json` row; `prisma-versions.spec.ts`), and Dependabot raises no alert for it.
- Any major upgrade other than zod: nx, `@nestjs/graphql`, `@nestjs/cli`, jest, cheerio.
- Turning Renovate's npm manager or `vulnerabilityAlerts` on. `renovate.json` leaves npm to the fork's lockfile procedure on purpose.
- Assay's lockfile.

## 5. Contracts

No API, GraphQL, MCP tool or `/health` change. The jobs-api contract with Assay is untouched. `zod` is not part of any published type. The exported `CanonicalJobSchema`, `SourceObservationSchema`, `FieldWithProvenanceSchema` and `RawJobSchema` become stricter on two timestamp forms (§3.1); nothing outside tests parses with them.

## 6. Test plan

| Check | Proves |
| --- | --- |
| `security-floors.spec.ts`, red on `f76964dcc` (two cases fail: zod 3.25.76, utils 12.0.0), green after | Every lockfile copy is at or above its fixed version, and stays so |
| `packages/models/__tests__/canonical-job.schema.spec.ts`, plus two cases: `CanonicalJobSchema` rejects `mergedAt: '2026-12-10T12:00:00+0200'` (red on zod 3) and accepts `'2026-12-10T12:00:00+02:00'`; and `packages/plugins/dedup-hybrid/` | The schemas' zod 4 behaviour, pinned, and the other suite that parses with them |
| Type check, `test:core` (includes `apps/mcp/__tests__`), `test:scripts`, `lint:docs` | Nothing else moved |
| `npm audit`: 5 high (the Prisma four and `nx`), and no entry for `zod`, `@graphql-tools/utils`, `@nestjs/graphql`, `@nestjs/apollo` or `protobufjs` | The measured result holds on the real install |
| Both images built from the commit. API: `/health` 200, and `POST /graphql` with `{ __typename }` answers `Query` when GraphQL is on. MCP: `/health` 200, and a JSON-RPC `initialize` over streamable HTTP with a key answers a result | The GraphQL schema still builds with utils 12.0.2, and the MCP SDK runs on zod 4 inside the pruned image |

## 7. Release

A patch release, 0.13.1, cut by the steps in `docs/CI.md` only on the owner's yes, with push and tag each asked for separately.
