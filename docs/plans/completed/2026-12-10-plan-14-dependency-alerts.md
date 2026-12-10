# Plan 14: Dependabot alerts on zod and @graphql-tools/utils (Spec 10058), for 0.13.1

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: done, closed 2026-12-10.** 0.13.1 (`v0.13.1` on `a0466e261`) was released and deployed at 20:20 UTC 2026-12-10 (log runs 95 to 98). Dependabot alerts #1, #4, #8, #9 and #15 are closed; the 11 left open are the accepted residue in spec §3.3. Written 2026-12-10 from `f76964dcc`. Rulings made during the work: no worktree (the repo commits directly on `develop`); an extra `atLeast` unit case in the floors test; smoke host ports 13001 and 23102, since a local service held 13002. Its scope is Spec 10058 only. The session handoff's other follow-ups and open items stay there.

A fresh reviewer (`jstack:j-agent`, Fable) read the draft the same day. Verdict: adopt with fixes, with five important and seven minor findings, each checked against the code before it was applied:
- The schema cases now pin zod 4's real change: two timestamp forms that zod 3 accepted are rejected. Both versions were run.
- `dedup-hybrid`'s suite, which parses with the schemas, is added to the checks.
- `npm audit` is accepted on its high set, not a total. The total had moved from 36 to 37 within the hour.
- Task 3 carries the full commands.
- Task 4 updates the index rows.
- The `protobufjs` floor is dropped from the test as more than it earns, though the bump stays.

**Goal:** Close the Dependabot alerts whose code runs in production (#1, #9 zod; #4, #8 `@graphql-tools/utils`), plus the in-range dev alert #15 (`protobufjs`), with no API change. A test keeps the lockfile at or above the fixed versions of the two production packages.

**Architecture:** This is a dependency change only. zod moves to `^4.6.6` in the root and `apps/mcp`. `@graphql-tools/utils` gets a root `overrides` pin at 12.0.2. `protobufjs` moves inside its range. A new script test reads `package-lock.json`, as `prisma-versions.spec.ts` does, and fails on any copy below its floor.

**Tech Stack:** npm 11 workspaces, Node 26 (`mise exec node@26 --`), Jest 30, ts-jest, Docker.

**Spec:** [`.specify/specs/10058-dependency-alert-fixes/spec.md`](../../../.specify/specs/10058-dependency-alert-fixes/spec.md)

## Global Constraints

- Floors, from the advisories: `zod` 4.6.6, `@graphql-tools/utils` 12.0.2. `protobufjs` moves to 7.6.6 without a floor in the test.
- `package.json` ranges: `"zod": "^4.6.6"` in the root `dependencies` and in `apps/mcp/package.json`. The `apps/mcp` change is what closes alert #1. Root `overrides`: `"@graphql-tools/utils": "12.0.2"`.
- No new dependency. The test compares versions without `semver`, which is not a root dependency.
- Leave `tslib` at 2.8.1 and the Prisma family as the lockfile holds them (`deviations.md`, `package-lock.json` row).
- Never run the whole Jest suite. Run the type check (`NODE_OPTIONS=--max-old-space-size=4096`), `test:core`, `test:scripts`, the suites named below and `lint:docs`. The plugin suites are left to CI, because the lockfile change reaches every plugin.
- No `/api/jobs/search` request in any smoke step. Generate fresh test keys with `openssl rand -hex 24`. Never use a key from `.env`.
- Commits are signed. Push and tag each need the owner's own yes.

## Review Focus

1. **The MCP SDK on zod 4 inside the pruned MCP image.** The SDK imports `zod/v3`, `zod/v4` and `zod/v4/core`. A missing subpath fails only at runtime, and no file in `apps/mcp/__tests__` drives the streamable HTTP transport. The `initialize` smoke in Task 3 covers it.
2. **The GraphQL schema built at API boot with utils 12.0.2 and `@whatwg-node/promise-helpers` 2.x.** A break shows only when the API boots with `ENABLE_GRAPHQL=true`. The `{ __typename }` smoke in Task 3 covers it.
3. **zod 4's stricter `datetime({ offset: true })`.** It rejects `+0200` and `HH:mmZ`, which zod 3 accepted (measured). Task 2 Step 1 pins both sides. Nothing outside tests parses with the schemas (spec §3.1).
4. **A later lockfile regeneration that lowers a floor.** Examples: the documented `npm install` after checking out upstream's lockfile, or `npm audit fix`. `security-floors.spec.ts` in Task 1 fails on it.
5. **`npm audit` totals drifting during the work.** New advisories land daily. Accept on the high set and the absence of the fixed packages (Task 2 Step 5), and record the totals as measured.

---

### Task 1: The lockfile floors test (red)

**Files:**
- Create: `scripts/__tests__/security-floors.spec.ts`

**Interfaces:**
- Produces: `FLOORS: Record<string, string>` (package name → lowest fixed version), used only by this test.

- [x] **Step 1: Write the test**

Read `package-lock.json` the way `scripts/__tests__/prisma-versions.spec.ts` does. For each name in `FLOORS`, collect every `packages` key equal to `node_modules/<name>` or ending in `/node_modules/<name>`. Assert that at least one copy exists, and that every copy's `version` is at or above the floor. `atLeast` compares the three numeric parts and ignores a `-prerelease` suffix. The failure must name the lock key and the version. The file's top comment says, in two lines, why the floors exist: Spec 10058 and the production paths.

```ts
const FLOORS: Record<string, string> = {
  zod: '4.6.6', // GHSA-mrhx-c7xc-m3w5, reached through @modelcontextprotocol/sdk in the MCP server
  '@graphql-tools/utils': '12.0.2', // GHSA-7mx3-vvmw-hjmv, GHSA-c4qx-w738-7hr3, the API's GraphQL
};

it.each(Object.entries(FLOORS))('every %s copy is at least %s', (name, floor) => {
  const copies = copiesOf(name); // [lockKey, version][]
  expect(copies.length).toBeGreaterThan(0);
  expect(copies.filter(([, v]) => !atLeast(v, floor))).toEqual([]);
});
```

- [x] **Step 2: Run it and see two failures**

Run: `mise exec node@26 -- npx jest scripts/__tests__/security-floors.spec.ts`
Expected: 2 failed, listing `["node_modules/zod","3.25.76"]` and `["node_modules/@graphql-tools/utils","12.0.0"]`.

### Task 2: Move the dependencies (green)

**Files:**
- Modify: `package.json` (`dependencies.zod`; `overrides`, a new first key `"@graphql-tools/utils": "12.0.2"`)
- Modify: `apps/mcp/package.json` (`dependencies.zod`)
- Modify: `package-lock.json` (regenerated, never hand-edited)
- Test: `packages/models/__tests__/canonical-job.schema.spec.ts`

**Interfaces:**
- Consumes: `security-floors.spec.ts` from Task 1.

- [x] **Step 1: Pin zod 4's timestamp behaviour in the schema spec (red)**

Add two cases, building on the spec's existing `fixture` (a valid `CanonicalJob`):
- `CanonicalJobSchema.safeParse({ ...fixture, mergedAt: '2026-12-10T12:00:00+0200' }).success` is `false`.
- `CanonicalJobSchema.safeParse({ ...fixture, mergedAt: '2026-12-10T12:00:00+02:00' }).success` is `true`.

Run: `mise exec node@26 -- npx jest packages/models/__tests__/canonical-job.schema.spec.ts`
Expected, on zod 3: 1 failed. The `+0200` case passes validation there.

- [x] **Step 2: Edit the three `package.json` values** given in Global Constraints.

- [x] **Step 3: Regenerate the lockfile and install**

Run: `mise exec node@26 -- npm install --package-lock-only --ignore-scripts && mise exec node@26 -- npm update protobufjs --package-lock-only --ignore-scripts && mise exec node@26 -- npm ci`
Expected: in `git diff package-lock.json`, the six `node_modules/` entries in spec §2 move. So do the `zod` range in the root and `apps/mcp` entries, utils' `@whatwg-node/promise-helpers` range, and promise-helpers' `engines`. If any other `node_modules/` version moves, stop and report it.

- [x] **Step 4: Run the floors test and the suites that parse with the schemas**

Run: `mise exec node@26 -- npx jest scripts/__tests__/security-floors.spec.ts packages/models/__tests__/canonical-job.schema.spec.ts && mise exec node@26 -- npx jest --testPathPatterns 'packages/plugins/dedup-hybrid/' --testPathIgnorePatterns e2e-spec`
Expected: all passing, including 13 in the schema spec.

- [x] **Step 5: Run the repository checks**

Run, in turn:
- `NODE_OPTIONS=--max-old-space-size=4096 mise exec node@26 -- npx tsc --project tsconfig.typecheck.json --noEmit` (expect exit 0)
- `mise exec node@26 -- npm run test:core` (expect all suites passing, including `apps/mcp/__tests__`)
- `mise exec node@26 -- npm run test:scripts` (expect all passing, including `security-floors` and `prisma-versions`)
- `mise exec node@26 -- npm audit` (expect 5 high: `prisma`, `@prisma/config`, `effect`, `deepmerge-ts`, `nx`; no entry for `zod`, `@graphql-tools/utils`, `@nestjs/graphql`, `@nestjs/apollo` or `protobufjs`. Write down the totals.)

### Task 3: Prove both images

**Files:** none. This is verification only.

- [x] **Step 1: Build both images from the working tree**

```bash
docker build -t trommel-api:spec-10058 --target runtime -f Dockerfile .
docker build -t trommel-mcp:spec-10058 --target runtime -f .deploy/mcp/Dockerfile .
```

Expected: both build.

- [x] **Step 2: API smoke, with GraphQL on**

```bash
KEY=$(openssl rand -hex 24)
docker run -d --name t10058-api -p 3001:3001 -e ENABLE_API_KEY_AUTH=true -e API_KEYS="$KEY" -e ENABLE_GRAPHQL=true trommel-api:spec-10058
curl -s localhost:3001/health
curl -s -X POST localhost:3001/graphql -H 'content-type: application/json' -H "x-api-key: $KEY" -d '{"query":"{ __typename }"}'
docker logs t10058-api 2>&1 | grep -c ERROR
```

Expected: `/health` answers 200 with `"version":"0.13.0"`, and `/graphql` gives `{"data":{"__typename":"Query"}}`. The ERROR count is 0. No Redis is needed, since the cache falls back to memory when `REDIS_URL` is unset.

- [x] **Step 3: MCP smoke**

The image already sets `MCP_TRANSPORT=http` and `MCP_HTTP_HOST=0.0.0.0` (`.deploy/mcp/Dockerfile:27-30`). The guard accepts only the Hosts `localhost`, `127.0.0.1` and `[::1]` (`http-guard.ts:9,55`), so curl `localhost`.

```bash
TOKEN=$(openssl rand -hex 24)
docker run -d --name t10058-mcp -p 3002:3002 -e MCP_HTTP_TOKEN="$TOKEN" trommel-mcp:spec-10058
curl -s localhost:3002/health
curl -s -X POST localhost:3002/mcp -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"spec-10058-smoke","version":"0"}}}'
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:3002/mcp -H 'content-type: application/json' -d '{}'
```

Expected: `/health` answers 200. `initialize` returns a `result` with `serverInfo`; it may arrive framed as an SSE `data:` line. The request without a token gets `401`.

- [x] **Step 4: Stop and remove both containers:** `docker rm -f t10058-api t10058-mcp`.

### Task 4: Records and the commit

**Files:**
- Modify: `docs/log.md` (a new entry at the top, `## 2026-12-<dd> run <next> — Spec 10058: Dependabot alerts on zod and @graphql-tools/utils`, taking the next free run number when written)
- Modify: `docs/index.md` (the plan 14 and Spec 10058 rows: draft → done)
- Modify: `docs/upstream-review/deviations.md`. In the `package-lock.json` row, add that `zod` moved to `^4.6.6` in the root and `apps/mcp` (Spec 10058). In the `overrides` row, add `@graphql-tools/utils` 12.0.2: fork-only, remove when `@nestjs/graphql` depends on 12.0.2 or later.
- Modify: `.specify/specs/10058-dependency-alert-fixes/{spec,plan,tasks}.md` (status `done`, ticks)
- Modify: this plan (ticks, status line)

- [x] **Step 1: Write the log entry.** It covers:
  - the alert numbers closed
  - the lockfile entries that moved
  - `npm audit` before (37: 9 high, 28 moderate at 19:35 UTC 2026-12-10) and after, as measured
  - zod 4's stricter timestamps
  - the residue table from spec §3.3, with each reason
  - the Task 3 smoke results
  - that the plugin suites are left to CI

- [x] **Step 2: Run** `mise exec node@26 -- npm run lint:docs`. Expected: no errors.

- [x] **Step 3: Review and commit**

Run `/simplify`, then `/code-review` on the staged diff, and apply the findings you can confirm. Then:

```bash
git add scripts/__tests__/security-floors.spec.ts packages/models/__tests__/canonical-job.schema.spec.ts package.json apps/mcp/package.json package-lock.json docs/log.md docs/index.md docs/upstream-review/deviations.md .specify/specs/10058-dependency-alert-fixes docs/plans/2026-12-10-plan-14-dependency-alerts.md
git commit -S -m "fix(deps): zod 4.6 and @graphql-tools/utils 12.0.2 for the Dependabot alerts (Spec 10058)"
```

Expected: a signed commit. Then ask the owner whether to push.

### Phase R: 0.13.1 (only on the owner's yes)

- [x] After the push and a green CI run on it, follow `docs/CI.md` "To cut a release" for 0.13.1. Push and tag are each asked for separately.
- [x] Check that Dependabot closes #1, #4, #8, #9 and #15, with `gh api 'repos/jrmatherly/Trommel/dependabot/alerts?state=open'`. 11 should stay open, the residue in spec §3.3, plus any alert raised since.
- [x] Send the release digests to the home-cluster coordinator, and send Assay a note that nothing changes for it.
- [x] Close: `git mv` this plan to `docs/plans/completed/` and repoint its links.
