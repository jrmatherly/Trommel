# Release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task, as for plans 1 to 4. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the fork a release it can deploy: two images published from a version tag, a CI that depends on no upstream repository, an API key the cluster's scraper can send, an MCP server fit to run, and a written deployment contract.

**Architecture:** One new function resolves the API key from either header, and every reader calls it, so the conflict rule lives in one place. The MCP fixes stay inside `apps/mcp`. The release workflow follows Assay's `release-image.yml`: a gate script, names derived from the repository, pinned actions. Each workflow rule is held by a script test that reads the YAML as text, as `scripts/__tests__/ci-workflow.spec.ts` already does.

**Tech Stack:** TypeScript, NestJS, Jest, GitHub Actions, Docker Buildx, bash for the one gate script. No new dependency.

**Spec:** [`.specify/specs/10005-release/`](../../../.specify/specs/10005-release/spec.md). Section numbers below (§4.1 and so on) are the spec's.

## What changes, and the order

| Task | Builds | Phase | Lands after | Upstream files touched |
| --- | --- | --- | --- | --- |
| 1 | Spec folder 10005 | done | — | 0 |
| 2 | Key resolver, Bearer, both-headers 400 | A | 1 | 5 in `apps/api/src/` |
| 3 | Bearer in the OpenAPI document and the README | A | 2 | `openapi.ts`, `health.controller.ts`, `README.md` |
| 4 | MCP timeout | A | 3 | `apps/mcp/src/tools.ts`, `index.ts` |
| 5 | MCP `GET /ready` | A | 4 | `apps/mcp/src/tools.ts`, `index.ts` |
| 6 | MCP source search and drift test | A | 5 | `apps/mcp/src/tools.ts`, `index.ts` |
| 7 | `ci.yml` without the registry action, actions pinned | B | 6 | `ci.yml`, `ci-workflow.spec.ts` |
| 8 | `release-image.yml`, `check-release.sh` | B | 7 | 0 (new files) |
| 9 | Upstream's two workflows removed | B | 8 | 2 removed |
| 10 | Four measurements | C | 9 | 0 |
| 11 | Deployment contract | C | 10 | `docs/DEPLOYMENT.md` |
| 12 | Owner steps | D | 11 | 0 |
| 13 | Close-out | E | 12 | 0 |

**The tasks land one at a time, in this order.** Tasks 4, 5 and 6 all edit `apps/mcp/src/tools.ts`, `index.ts` and `apps/mcp/README.md`; Tasks 7, 8 and 9 all edit `docs/CI.md`; and almost every task adds a row to `docs/upstream-review/deviations.md` and a section to `docs/log.md`. The code of Task 2 does not depend on Task 4's, and Phase B does not depend on Phase A, but two tasks in flight at once would collide in those shared files. Each task ends in one commit, made when the owner asks. As in plans 1 to 4, the review of task N may overlap the implementation of task N+1.

## Global Constraints

- Every command runs as `mise exec node@26 -- <command>` from the repo root in a shell where `node -v` is not 26.14.0. The commands below are written without the prefix.
- Never run a `*.e2e-spec.ts`, never set `EVER_JOBS_E2E`, and never send a request to a real job site.
- A container runs with `--network none` and no `-p`, or on a network made with `docker network create --internal`. Probe it with `docker exec <name> node -e "fetch(...)"`. A probe of the API's search route sends a body that fails validation (`{"resultsWanted":"x"}`), so no search starts.
- The only network use allowed is a `gh api` GET against a public repository (Tasks 7 and 8), an image pull from a registry (`node`, `redis:8-alpine`), and what `docker build` fetches. Pull `redis:8-alpine` before the internal network is made.
- Never read or name `.env`, `trommel.env` or `assay.env` in a command (the workspace renamed them from `jobs.env` and `hust.env` on 2026-12-04; the old names are covered too). A key is compared by hash and never printed. Test keys are made up in the test or the command.
- TypeScript only under `apps/`, `packages/` and `scripts/`. The gate script is bash under `.github/scripts/`, which the hook does not cover.
- Each task that edits an upstream-owned file adds a row to `docs/upstream-review/deviations.md` (columns `Upstream | Ours | Since | Verdict for an upstream change | Recorded in`). The verdict starts with one of the words the table already uses: `ADAPT.`, `ADOPT`, `SKIP` or `Fork-only.`.
- Log entries go under the existing `## 2026-12-04 — Spec 10005: release` header of `docs/log.md` as a `###` section, or under a new dated header on a later day. A new file under `docs/` or `.specify/` gets a row in `docs/index.md`. `npm run lint:docs` passes after any change under `docs/` or `.specify/`.
- A commit message goes in a file and is passed with `git commit -F`. Conventional Commits; scope is the package or area (`api`, `mcp`, `ci`, `docs`).
- The baseline at the start, measured at `24645c99`: type check 0 errors; `test:scripts` 26 suites, 388 tests; `test:core` 190 suites, 6,884 tests; CLI and MCP 19 suites, 240 tests. Re-measure before Task 2. A count may rise and never fall.
- No hostname, namespace or tracker key of the owner's cluster goes into a tracked file. The repository is public.

## Review Focus

Ways this change goes wrong. Each has a test in the task named.

1. **Authentication and rate limiting disagree about the key.** The guard learns Bearer and the tracker does not, so a Bearer caller is counted by address. Task 2 has one resolver and a test that both headers give the same tracker.
2. **Bearer becomes a second chance.** A wrong key header falls through to a valid Bearer. Task 2's table test has that row, and it must answer 400.
3. **The 400 leaks out of the guarded routes.** A probe with both headers, or any request with auth off, answers 400. Task 2 tests `/health` and auth off.
4. **The tracker throws on a conflict** and turns a 400 into a 500. Not reachable today: `ApiKeyGuard` is registered before the throttler (`apps/api/src/app.module.ts:134,139`), so a conflict is refused first. Task 2 keeps the cheap test, so a reordering cannot break it.
5. **The key header and the Bearer header are the same header.** With `API_KEY_HEADER_NAME=authorization` every Bearer request would count as both. Task 2 stops the boot on that value.
6. **A key reaches a message or a log.** Task 2 asserts the 400 body holds neither value. Task 10 reads every logger.
7. **`/ready` hangs.** A check with no bound looks like a dead process to the probe. Task 5 bounds it at 5 s and tests it.
8. **The source search returns too much.** A broad query returns hundreds of rows. Task 6 caps a response at 50 rows and tests the cap.
9. **The release workflow publishes from the wrong ref or the wrong version.** A manual run from a branch, or a tag that does not match `package.json`. Task 8's gate script refuses both, and its test runs the script against bad refs.
10. **A removed workflow comes back in an upstream port.** Task 9 adds a test that fails when either file exists.

---

### Task 2: One key resolver, Bearer, both headers refused

**Files:**
- Create: `apps/api/src/auth/request-key.ts`, `apps/api/src/auth/__tests__/request-key.spec.ts`
- Modify: `apps/api/src/auth/api-key.guard.ts`, `gql-throttler.guard.ts`, `docs-gate.ts`, `include-raw-access.ts`, `apps/api/src/config/env-check.ts`, their specs, `docs/upstream-review/deviations.md`

**Interfaces:**
- Produces:

```ts
export type RequestKey =
  | { kind: 'none' }
  | { kind: 'key'; value: string }
  | { kind: 'conflict' };

/** The key a request carries in the key header or as `Authorization: Bearer`. Never throws. */
export function resolveRequestKey(config: ConfigService, request: Request | undefined): RequestKey;

/** The key, `undefined` for none, or a 400 for both headers. For callers that require a key. */
export function requireSingleKey(config: ConfigService, request: Request | undefined): string | undefined;
```

- A key header that is present and empty is `none`, as the guard treats it today (`if (!providedKey)`).
- `Authorization: Bearer` with an empty token is `kind: 'key'` with `value: ''`: present and invalid.
- Node joins a repeated `x-api-key` into one string (`"k1, k2"`), which matches no key, and keeps the first of a repeated `Authorization` (measured). Neither needs code.

- [x] **Step 1: Re-measure the baseline** with the four commands in Global Constraints. Record the counts in the task report.
- [x] **Step 2: Write `request-key.spec.ts`** with one case per row of the spec's §4.2 table, plus: the scheme matched as `bearer`, `BEARER` and `Bearer`; `Basic abc` ignored; a custom `API_KEY_HEADER_NAME`; an empty key header with a valid Bearer gives the Bearer key; an undefined request gives `none`; `requireSingleKey` throws `BadRequestException` whose message names both header names and contains neither key.
- [x] **Step 3: Run it.** `npx jest --testPathPatterns apps/api/src/auth/__tests__/request-key`. Expected: FAIL, module not found.
- [x] **Step 4: Write `request-key.ts`.** Read the key header by `config.get('auth.headerName', 'x-api-key')` lower-cased. Read `authorization`, match `/^Bearer(?:\s+(.*))?$/i` on the trimmed value. Both present is `conflict`. Run Step 3's command. Expected: PASS.
- [x] **Step 5: Replace `readApiKey`.** It has 4 call sites: `api-key.guard.ts:61` and `:151`, `docs-gate.ts:57`, `include-raw-access.ts:73` (plus its definition and two imports). Each calls `requireSingleKey`. Delete `readApiKey` and its export once nothing imports it. `docsGate` answers through `res` and does not throw, so it catches the `BadRequestException` and sends its status and body the way it sends the 403.
- [x] **Step 6: Change `GqlThrottlerGuard.getTracker`** to call `resolveRequestKey` inside the existing `auth.enabled` check, which stays: `kind: 'key'` with a value in `auth.apiKeys` gives `key:<sha256>`, anything else gives `req.ip`. It no longer reads the header itself. `gql-throttler.guard.spec.ts:249` fails if the `auth.enabled` check is lost.
- [x] **Step 7: Stop the boot on `API_KEY_HEADER_NAME=authorization`.** In `apps/api/src/config/env-check.ts`, add the case to the existing checks: the name compared without regard to case, one error line that names the variable. Add its test beside the existing env-check tests.
- [x] **Step 8: Extend the existing specs.** In `api-key.guard.spec.ts`: Bearer alone passes on a standard and an admin route; both headers answer 400 on each; a probe route with both headers passes; auth off with both headers passes. In `gql-throttler.guard.spec.ts`: the same key through either header gives the same tracker; both headers gives the address and does not throw. In `docs-gate.spec.ts` and `include-raw-access.spec.ts`: one Bearer case and one conflict case each.
- [x] **Step 9: Run the baseline.** Expected: type check 0 errors, `test:core` passes with a higher test count.
- [x] **Step 10: Live check.** Build `docker build -t trommel-api:plan5 .`, run it with `--network none`, `ENABLE_API_KEY_AUTH=true` and one made-up 32-character key. From inside: `/metrics` with Bearer answers 200; a search POST with `{"resultsWanted":"x"}` answers 400 with Bearer alone (the message is about `resultsWanted`), 400 with both headers and a body that names both headers, 403 with neither; `/health` with both headers answers 200. Run again with `ENABLE_API_KEY_AUTH=false`: the bad-body POST with both headers answers 400 with the message about `resultsWanted`. Run once with `API_KEY_HEADER_NAME=authorization`: the container exits with the one error line.
- [x] **Step 11: Add the deviation row.** Upstream: the key is read from the configured header only, in `readApiKey` and again in the throttler. Ours: `resolveRequestKey` in `request-key.ts` is the only reader; Bearer is accepted; both headers answer 400; `API_KEY_HEADER_NAME=authorization` stops the boot. Verdict: `ADAPT.` A port that touches any of the five files is merged by hand, keeping every key read on the resolver.
- [x] **Step 12: Commit.** `feat(api): accept the API key as a Bearer credential and refuse a request with both`

Unit: Steps 2, 7, 8, 9. Live: Step 10.

### Task 3: Bearer in the OpenAPI document and the README

**Files:**
- Modify: `apps/api/src/openapi.ts`, `apps/api/src/jobs/health.controller.ts`, `apps/api/__tests__/integration/openapi-security.integration.spec.ts`, `README.md`, `docs/upstream-review/deviations.md`

- [x] **Step 1: Extend the existing spec.** `openapi-security.integration.spec.ts` already asserts that `document.security` contains the `api-key` entry (line 84). Add: `components.securitySchemes` holds a `bearer` scheme of type `http`; `document.security` has two entries, one per scheme. Two entries means either satisfies it; one entry with both names would mean both are required, which §4.2 refuses. Run `npx jest --testPathPatterns apps/api/__tests__/integration/openapi-security`. Expected: FAIL.
- [x] **Step 2: Add the scheme.** In `openapi.ts`, export `BEARER_SECURITY_SCHEME = 'bearer'`, call `.addBearerAuth({ type: 'http', scheme: 'bearer', description: ... }, BEARER_SECURITY_SCHEME)` and a second `.addSecurityRequirements(BEARER_SECURITY_SCHEME)`. Add one sentence to the description text: send the key in one header, never both. The two `@ApiSecurity(API_KEY_SECURITY_SCHEME)` decorators in `health.controller.ts` (lines 333 and 373) each get a second decorator for the Bearer scheme.
- [x] **Step 3: Run the spec and the baseline.** Expected: PASS.
- [x] **Step 4: README.** In the section that shows `x-api-key` (`grep -n "x-api-key" README.md`), add the Bearer form and the both-headers rule in two sentences.
- [x] **Step 5: Deviation row, lint, commit.** `docs(api): describe both ways to send the API key`

Unit: Steps 1, 3. Live: n/a.

### Task 4: MCP timeout to the API

**Files:**
- Modify: `apps/mcp/src/tools.ts`, `apps/mcp/src/index.ts`, a new `apps/mcp/__tests__/tools-timeout.spec.ts`, `apps/mcp/README.md`, `.env.example` (the fork block at its end), `docs/upstream-review/deviations.md`

**Interfaces:**
- Produces: `export function apiTimeoutMs(env?: NodeJS.ProcessEnv): number` in `tools.ts`. Default 150000. Throws an `Error` that names `EVER_JOBS_MCP_API_TIMEOUT_MS` when the value is set and is not a positive integer.

A test cannot prove the timeout by waiting: axios does not apply `timeout` when a test supplies its own adapter (measured: a 50 ms timeout with a 300 ms stub adapter resolved), and every MCP spec mocks `axios.create`. The test asserts the value handed to the client.

- [x] **Step 1: Write the failing tests.** `apiTimeoutMs({})` is 150000; `'200000'` is 200000; `'0'`, `'-1'`, `'12.5'`, `'abc'` and `''` each throw an error that names the variable. With `axios.create` mocked as the other MCP specs mock it: a tool call makes `axios.create` receive `timeout: 150000` by default and the variable's value when it is set.
- [x] **Step 2: Implement.** `getClient()` passes `timeout: apiTimeoutMs()`. `main()` in `index.ts` calls `apiTimeoutMs()` once before it starts either transport, inside its existing `catch`, so a bad value prints one line on stderr and exits 1. `index.ts` runs `main()` on import, so the exit is checked in the live step and the unit test covers `apiTimeoutMs` throwing.
- [x] **Step 3: Run** `npx jest --testPathPatterns apps/mcp`. Expected: PASS, test count above the baseline.
- [x] **Step 4: Live check.** Build `docker build -f .deploy/mcp/Dockerfile -t trommel-mcp:plan5 .` and run it with `--network none`, a made-up token and `EVER_JOBS_MCP_API_TIMEOUT_MS=abc`. Expected: exit 1 and one line that names the variable.
- [x] **Step 5: Document.** One row in the README's settings table and one commented line in the `.env.example` fork block: the value must be larger than the API's `EVER_JOBS_FANOUT_DEADLINE_MS`. `scripts/__tests__/env-example.spec.ts` must still pass (comments on their own line).
- [x] **Step 6: Deviation row, commit.** `fix(mcp): wait longer than the API's search deadline`

Unit: Steps 1, 3. Live: Step 4.

### Task 5: MCP `GET /ready`

**Files:**
- Create: `apps/mcp/src/ready.ts`, `apps/mcp/__tests__/ready.spec.ts`
- Modify: `apps/mcp/src/tools.ts`, `apps/mcp/src/index.ts`, `apps/mcp/README.md`, `docs/upstream-review/deviations.md`

**Interfaces:**
- Produces, in `tools.ts`: `export async function checkApiReady(): Promise<{ ready: true } | { ready: false; reason: string }>`. It calls `getClient().get('/health', { timeout: 5000, validateStatus: () => true })`. `reason` is `unreachable`, `timeout` or `status <code>`, and never holds a URL, a key or a token.
- Produces, in `ready.ts`: `export function readyHandler(check = checkApiReady): express.RequestHandler`, which answers 200 `{ status: 'ready' }` or 503 `{ status: 'not ready', reason }`.

The check goes through the tools' own axios client, not `fetch`: `EVER_JOBS_API_URL` may carry `user:password@` (`displayApiUrl`, `tools.ts:94`), and `fetch` refuses such a URL (measured: `TypeError: Request cannot be constructed from a URL that includes credentials`), so a `fetch` check would answer 503 while the tools worked. The handler is its own file because importing `index.ts` starts the server.

- [x] **Step 1: Write the failing tests.** For `checkApiReady`, with the axios client mocked: status 200 gives ready; 503 gives `status 503`; a rejection with code `ECONNREFUSED` gives `unreachable`; a rejection with code `ECONNABORTED` gives `timeout`; the client was called with `timeout: 5000`. For `readyHandler` on a bare express app, the way `apps/mcp/__tests__/http-guard.spec.ts` builds one: 200 when the check is ready, 503 with the reason when it is not, and the 503 body contains no part of a made-up token set in the environment.
- [x] **Step 2: Implement** both functions. In `index.ts`, register `app.get('/ready', readyHandler())` beside `/health`, before `app.use('/mcp', guard.middleware)`, so it is outside the guard. `/health` does not change.
- [x] **Step 3: Run** `npx jest --testPathPatterns apps/mcp`. Expected: PASS.
- [x] **Step 4: Live check.** Rebuild the MCP image, run it with `--network none` and a made-up token. From inside: `/health` answers 200, `/ready` answers 503 with `reason` `unreachable`, and the body contains no part of the token.
- [x] **Step 5: README row, deviation row, commit.** `feat(mcp): add a readiness route that reflects the API`

Unit: Steps 1, 3. Live: Step 4.

### Task 6: MCP source search and drift test

**Files:**
- Create: `scripts/generate-mcp-source-ids.ts`, `apps/mcp/src/source-ids.generated.ts`, `scripts/__tests__/mcp-sources.spec.ts`, `apps/mcp/__tests__/tools-list-sources.spec.ts`
- Modify: `apps/mcp/src/tools.ts`, `apps/mcp/src/index.ts`, `apps/mcp/README.md`, `package.json` (one script line), `docs/upstream-review/deviations.md`

**What is there today (measured 2026-12-04):**
- `SOURCES` in `tools.ts:340` is 158 hand-written `SourceInfo` rows (85 job boards, 38 ATS, 15 company, 13 remote, 7 aggregators), 21 KB as JSON. All 158 ids are in the `Site` enum.
- The `Site` enum (`packages/models/src/enums/site.enum.ts`) has 1,961 values. 1,663 plugins declare the company category, so the tool lists 15 of about 1,663 company sources.
- `source` on the search tools is a free string with no check, and its description says "Omit to search all sources" (`index.ts:82-86`).
- `tools.ts:5` says "166+", `index.ts:60` "28+ ATS", `index.ts:328` "163+ job sources", and `apps/mcp/README.md:3` and `:195` hold counts.
- `.deploy/mcp/Dockerfile` copies only `apps/mcp/src` and installs no `@ever-jobs/*` package, so the server cannot import the `Site` enum. The full list has to be a committed file under `apps/mcp/src`.
- `apps/mcp/__tests__/tools-remote-sources.spec.ts:112` requires the remote ids of `SOURCES` to equal the plugins that declare `category: 'remote'` exactly. The curated rows do not change, so it keeps passing.

**Contract (spec §4.3, owner's decision Q-138):** `list_sources` with no `query` returns the curated rows, as today. With `query`, it searches every source id the code has, returns at most 50 rows and states how many matched.

**Interfaces:**
- `source-ids.generated.ts` exports `ALL_SOURCE_IDS: readonly { id: string; category: string }[]`, one entry per `Site` value, sorted by id, with a header comment that says it is generated and by which command. `category` is the plugin's `SiteCategory` value, or `'unknown'` where the generator finds none.
- `listSources(type?: string, query?: string): { total: number; returned: number; truncated: boolean; note: string; sources: SourceRow[] }`. A row from the curated list is a full `SourceInfo`. A row found only in `ALL_SOURCE_IDS` is `{ id, category }`.

- [x] **Step 1: Write the drift test.** `scripts/__tests__/mcp-sources.spec.ts` imports `ALL_SOURCE_IDS` and the `Site` enum by relative path and asserts: the two id sets are equal (print the first 20 of each difference); every curated id in `SOURCES` is in the enum; and no count literal appears in `apps/mcp/src/**/*.ts` or `apps/mcp/README.md`, with the pattern `/\b\d{2,5}\+?\s+(job\s+)?(sources|job boards|ats|boards|platforms)\b/i`. Run `npx jest --testPathPatterns scripts/__tests__/mcp-sources`. Expected: FAIL (no generated file, and the count literals listed above).
- [x] **Step 2: Write the generator.** `scripts/generate-mcp-source-ids.ts` reads the `Site` enum and each plugin's declared category the way `pluginRemoteSites()` in `tools-remote-sources.spec.ts` reads `category: 'remote'` from the plugin service files, and writes the file. Add `"generate:mcp-sources": "ts-node --project tsconfig.base.json -r tsconfig-paths/register scripts/generate-mcp-source-ids.ts"` to `package.json`. Run it. Report how many ids got `'unknown'`; more than 20 means the category read is wrong, so stop and report.
- [x] **Step 3: Write the tool tests** in `tools-list-sources.spec.ts`: no `query` returns the 158 curated rows and `truncated: false`; `query: 'strip'` finds the Stripe source by id; a query that matches a curated row returns its full `SourceInfo`; a one-letter query returns 50 rows, `truncated: true` and `total` above 50; `type` and `query` together filter by both; a query with no match returns an empty list and a note that says so. Expected: FAIL.
- [x] **Step 4: Implement.** `listSources` matches `query` case-insensitively against the id, and against the name of a curated row. `note` says the list is a curated subset when there is no query, and how many more matched when it is truncated. Add the `query` argument to the `list_sources` schema in `index.ts`, and rewrite its description: the default list is curated, `query` finds any source by name. Change the `source` descriptions on `search_jobs` and `search_remote_jobs`: name a source where one is known, find its id with `list_sources`, and omitting it searches every source and takes much longer. `compare_sources` stays on the curated rows and says so in its `note`. The `everjobs://sources` resource is unchanged.
- [x] **Step 5: Remove the count literals** from `tools.ts:5`, `index.ts:60`, `index.ts:328` and the README. Correct the comment near `index.ts:8` that says the transport is stdio only.
- [x] **Step 6: Run** the drift test, `npx jest --testPathPatterns apps/mcp` and `npm run test:scripts`. Expected: PASS. Then measure the response size: `node -e` over the built output for `listSources('all')` and for `listSources('all', 'a')`, in bytes. Expected: the first about 21 KB, the second under 10 KB. Report both.
- [x] **Step 7: Live check.** Rebuild the MCP image, which proves it builds with the generated file and without the plugin packages. From inside, with the token: `tools/list` returns six tools, and a `tools/call` of `list_sources` with a query returns rows.
- [x] **Step 8: Deviation row, commit.** `feat(mcp): find any source by name, and test the list against the code`

Unit: Steps 1, 3, 6. Live: Step 7.

### Task 7: `ci.yml` without the registry action, every action pinned

**Files:**
- Modify: `.github/workflows/ci.yml`, `scripts/__tests__/ci-workflow.spec.ts`, `docs/CI.md`, `docs/upstream-review/deviations.md`

- [x] **Step 1: Change the tests first.** In `ci-workflow.spec.ts`: delete the `expect-vip` assertion in the `test-sources` block (near line 80). In the Test (Core) block (near line 108), change the expected secrets of that one job from `['secrets.VERDACCIO_TOKEN']` to `[]`; the `EXA_API_KEY` secret is in another job and is not part of this assertion. Add a fork `describe`: take every `uses:` value in `ci.yml` with `/uses:\s*(\S+)/`, which leaves out the trailing version comment, and expect each to match `/^actions\/[\w.-]+@[0-9a-f]{40}$/`; and expect neither `ever-co/` nor `VERDACCIO` in a non-comment line. Run `npx jest --testPathPatterns scripts/__tests__/ci-workflow`. Expected: FAIL.
- [x] **Step 2: Delete the 8 `Configure Registry` steps.** Each is the `- name: Configure Registry` block with its `uses:` and four `with:` lines. Confirm with `grep -c configure-registry .github/workflows/ci.yml`: 8 before, 0 after. Leave the `vars.RUNNER_*` labels as they are.
- [x] **Step 3: Pin the two actions** to the newest v7 release of each. Find it with `gh api repos/actions/checkout/releases/latest --jq .tag_name`, resolve it with `gh api repos/actions/checkout/git/ref/tags/<tag> --jq '.object.type, .object.sha'`, and the same for `actions/setup-node`. If the type is `tag`, dereference it with `gh api repos/<owner>/<repo>/git/tags/<sha> --jq .object.sha`. Write `uses: actions/checkout@<sha> # v7.x.y`. Expected: 9 checkout lines and 8 setup-node lines changed. On 2026-12-04 the newest were checkout v7.0.1 and setup-node v7.2.0; re-resolve on the day.
- [x] **Step 4: Run** the spec from Step 1 and `npm run test:scripts`. Expected: PASS.
- [x] **Step 5: Docs.** `docs/CI.md` does not mention the registry step today, so nothing is removed; add one sentence that actions are pinned by commit. Deviation row: upstream calls its registry action in every job and pins by tag; ours does neither. Verdict: `ADAPT.` A new upstream job loses its registry step and gets pinned actions; the test fails otherwise.
- [x] **Step 6: Commit.** `ci: drop the upstream registry action and pin every action to a commit`

Unit: Steps 1, 4. Live: verified on 2026-12-04, when the first push ran CI at `aec0c75d` and it passed (Task 12).

Found by the review and not fixed here: `setupSteps` in `ci-workflow.spec.ts:53-61` looks for the text `run: npm ci`, which no job has (each runs `npm ci` inside a `run: |` block), so the "same setup steps" test compares empty strings. Task 11 records it in the audit register.

### Task 8: `release-image.yml` and `check-release.sh`

**Files:**
- Create: `.github/workflows/release-image.yml`, `.github/scripts/check-release.sh`, `scripts/__tests__/release-workflow.spec.ts`
- Modify: `docs/CI.md`

**Changed after this task was written (Q-140, 2026-12-04):** the gate also requires the ref to be a tag and `ci.yml` to have a successful push run for the commit, and the job has a third permission, `actions: read`. Spec §4.1 is current where it differs from the steps below.

**Model:** `../assay/.github/workflows/release-image.yml` and `../assay/.github/scripts/check-release.sh` in the sibling checkout. Take the structure and the pinned SHAs of `actions/checkout`, `docker/setup-buildx-action`, `docker/login-action` and `docker/build-push-action` from it, and re-resolve each SHA against its tag as in Task 7 Step 3 before trusting it (on 2026-12-04 each matched: v7.0.1, v4.4.1, v4.8.0, v7.4.0). Leave out everything about `NEXT_PUBLIC_*` and the migrate image.

- [x] **Step 1: Write the test.** `release-workflow.spec.ts` reads the YAML as text (same helpers as `ci-workflow.spec.ts`) and asserts each row of the spec's §4.1 table:
  - the tag trigger and `workflow_dispatch`;
  - top-level `permissions` is `contents: read`, and the job's `permissions` block lists exactly `contents: read` and `packages: write` (a job-level block replaces the top-level one, so `contents: read` must be repeated);
  - `persist-credentials: false`; `cancel-in-progress: false`; `runs-on: ubuntu-26.04`;
  - both image names built from `${GITHUB_REPOSITORY,,}` with `-api` and `-mcp`;
  - `platforms: linux/amd64` twice; no `latest`; `provenance: mode=max` and `sbom: true` twice;
  - every `uses:` value pinned to a 40-character SHA;
  - the API build names `file: ./Dockerfile` and `target: runtime`, the MCP build `file: ./.deploy/mcp/Dockerfile` and `target: runtime`, both with `context: .`;
  - each build sets `labels:` with `org.opencontainers.image.source`, `org.opencontainers.image.revision` and `org.opencontainers.image.version`;
  - the summary step prints both digests.

  A second block runs `check-release.sh` with `child_process.spawnSync` in a temp directory that holds a `package.json` with version `0.1.0`: `REF_NAME=v0.1.0` prints `version=0.1.0` and exits 0; `v0.1`, `v0.1.0-rc1`, `0.1.0`, `develop` and an empty ref exit 1; `v0.2.0` exits 1 with a message that names both versions. A third block asserts the three version literals agree: `package.json`, `.setVersion('…')` in `apps/api/src/openapi.ts` and `SERVER_VERSION` in `apps/mcp/src/index.ts`. Expected: FAIL, no such file.
- [x] **Step 2: Write `check-release.sh`.** Assay's script without the `APP_URL` check: `set -euo pipefail`, the regex `^v([0-9]+)\.([0-9]+)\.([0-9]+)$` on `REF_NAME`, then compare the version with `node -p "require('./package.json').version"` and exit 1 when they differ. Reasons go to stderr.
- [x] **Step 3: Write the workflow.** One job, `ubuntu-26.04`, `timeout-minutes: 60`. Steps: checkout, gate, name the images into `GITHUB_ENV`, Buildx, GHCR login with `GITHUB_TOKEN`, build and push the API image, build and push the MCP image with its own cache scope (`cache-from: type=gha,scope=mcp`, `cache-to: type=gha,mode=max,scope=mcp`), write both `name:version@digest` lines to `GITHUB_STEP_SUMMARY`. The gate step runs after checkout, so `package.json` is there; the runner image carries Node, so no setup step is needed for `node -p`.
- [x] **Step 4: Run** the spec and `npm run test:scripts`. Expected: PASS.
- [x] **Step 5: Build both images locally with the workflow's arguments.** `docker buildx build --platform linux/amd64 --target runtime -f Dockerfile -t trommel-api:plan5 .` and `docker buildx build --platform linux/amd64 --target runtime -f .deploy/mcp/Dockerfile -t trommel-mcp:plan5 .`. Expected: both succeed. On an arm64 host the amd64 build runs under emulation and is slow; report how long it took.
- [x] **Step 6: `docs/CI.md`** gains a section on the release: how to cut one (bump the three version literals, tag, push the tag), what it publishes, where the digests appear, and what to do when a run fails part-way: re-run it, since a re-run pushes the same tag names again and the cluster pins by digest; a release that must not be reused is replaced by the next patch version.
- [x] **Step 7: Commit.** `ci: publish the API and MCP images on a version tag`

The workflow is a new fork-only file. Its record in the deviations table is the row Task 9 rewrites.

Unit: Steps 1, 4. Live: Step 5; the workflow itself is unverified until a tag is pushed (Task 12).

### Task 9: Remove upstream's publish and deploy workflows

**Files:**
- Delete: `.github/workflows/docker-build-publish.yml`, `.github/workflows/deploy-do-prod.yml`
- Modify: `scripts/__tests__/release-workflow.spec.ts`, `docs/upstream-review/deviations.md` (the existing row on these two workflows), `docs/CI.md`, `docs/DEPLOYMENT.md`

AGENTS.md rule 9 forbids deleting a user-authored file. These two are upstream's, they cannot run here, the owner decided on 2026-12-03 that the fork drops them, and git keeps them. Assay removed its upstream workflows the same way.

- [x] **Step 1: Add the test.** In `release-workflow.spec.ts`: neither file exists, and no file under `.github/workflows/` contains `ghcr.io/ever-jobs` or `DO_ENABLED`. Expected: FAIL.
- [x] **Step 2: Remove them** with `git rm`. Keep `.deploy/k8s/k8s-manifest.prod.yaml`: `scripts/__tests__/shipped-defaults.spec.ts:77` reads it. No script test reads either removed file.
- [x] **Step 3: Find every mention.** `grep -rn "docker-build-publish\|deploy-do-prod" --include='*.md' --include='*.ts' --include='*.yml' . --exclude-dir=node_modules --exclude-dir=.git`. Correct each live doc. These are history and stay as they are: `docs/log.md`, `docs/plans/completed/`, `docs/questions.md`, and every spec folder under `.specify/specs/` other than `10005-release`.
- [x] **Step 4: Rewrite the deviations row** that begins "`docker-build-publish.yml` pushes both images": "Not built yet" becomes what Task 8 built (`release-image.yml`, `check-release.sh`, the two image names). Verdict: `SKIP` any upstream change to either removed file; the test fails if one comes back.
- [x] **Step 5: Run** `npm run test:scripts` and `npm run lint:docs`. Expected: PASS.
- [x] **Step 6: Commit.** `ci: remove the upstream publish and deploy workflows`

Unit: Steps 1, 5. Live: n/a.

### Task 10: Four measurements

No file under `apps/` or `packages/` changes. Results go in the spec's §4.4 (Task 11) and in a `###` section of `docs/log.md`, each labelled measured or read from code. Use the images Tasks 2 to 6 built, rebuilt from HEAD.

- [x] **Step 1: Redis URL form.** The API cannot show this from its boot log or `/health`: `cache.service.ts:32-36` logs "store: Redis" whenever `REDIS_URL` is set, and `cache.module.ts:35-40` builds a client that connects on first use, which is inside a search. So measure the client the image carries, directly. `docker pull redis:8-alpine`, then `docker network create --internal trommel-plan5`. Start Redis on it with `--requirepass <made-up>`. Start `trommel-api:plan5` on the same network with auth on. For each URL form (`redis://default:<password>@redis:6379`, `redis://:<password>@redis:6379`, and one with a wrong password), run inside the API container a `node -e` that builds `new Keyv({ store: new KeyvRedis(url) })` from the image's own `keyv` and `@keyv/redis`, sets a key, gets it back and prints the result or the error text. Record which forms work, the error a wrong password gives, and whether that error text contains the password (pipe it to `grep -c`, never print it). Remove the containers and the network.
- [x] **Step 2: Read-only root.** Run the API image with `--network none --read-only --cap-drop ALL --tmpfs /tmp --tmpfs /app/data --tmpfs /app/logs` and probe `/health` and `/ready`. Then run it three more times, each without one of the three tmpfs mounts, and record which are needed and the path any error names. Run the MCP image with `--network none --read-only --cap-drop ALL` and no tmpfs, and probe `/health`. The API with the default in-memory store should need none of them; `apps/api/src/jobs/store-bootstrap.factory.ts:330` creates a directory only for the sqlite store.
- [x] **Step 3: Loggers that print request headers.** Read every `Logger` call and interceptor under `apps/api/src` that takes a request (`codegraph explore "LoggingInterceptor HttpExceptionFilter MetricsInterceptor requestContextMiddleware"`, then `grep -rn "headers" apps/api/src --include='*.ts' | grep -v __tests__`). Record each place a header value could reach a log, or that there is none. Read from code; say so.
- [x] **Step 4: Cache key size.** Read `searchCacheParams` and the cache service (`codegraph explore "searchCacheParams CacheService"`). Record how a key is built and its length for a typical search body. Read from code; say so.
- [x] **Step 5: Log section, lint, commit.** `docs(spec-10005): record the four deployment measurements`

Unit: n/a. Live: Steps 1, 2.

### Task 11: Deployment contract

**Files:**
- Modify: `.specify/specs/10005-release/spec.md` (§4.4), `docs/DEPLOYMENT.md`, `docs/plans/2026-12-03-audit-findings.md`, `docs/upstream-review/deviations.md` (`DEPLOYMENT.md` is upstream's)

- [x] **Step 1: Fill in §4.4.** Replace each "to be measured" cell with Task 10's result and its label.
- [x] **Step 2: `docs/DEPLOYMENT.md`.** Add one fork section that states the two images, how a release is cut, and points at §4.4 for what a deployment must set. Do not copy the table: one copy, in the spec.
- [x] **Step 3: Audit register.** Add rows under "Found while fixing" for what this spec leaves: the MCP server has no rate limit or caller identity; its SDK is one protocol revision behind; the scraper's key is full access; `/metrics` shares the API's port; `setupSteps` in `ci-workflow.spec.ts` compares empty strings; the three version literals are bumped by hand.
- [x] **Step 4: Lint, commit.** `docs(spec-10005): state what a deployment must set`

### Task 12: Owner steps

Each push and each tag needs its own yes from the owner. The agent prepares and checks; the owner acts.

- [x] **Step 1: Before the push.** Run the whole baseline once more and the docs lint, and report the counts. Confirm Assay's client still sends one header: `grep -n "x-api-key\|[Aa]uthorization" ../assay/packages/jobs-api/src/index.ts`. Give the owner the settings of the spec's §6 items 1 and 2 to apply, ask for his decision on Dependabot (§6 item 3), and give him the tag ruleset of §6 item 4 to add before the first tag.
- [x] **Step 2: First push**, on the owner's word: `git push origin develop`. No `-u`: `develop` tracks the read-only remote on purpose, and the git guards rely on that. Then confirm the default branch on GitHub is the one the owner wants, bind CI status and read the first run. A red job is fixed in a new commit before any tag.
- [x] **Step 3: Tag `v0.1.0`**, on the owner's word, after Spec 10006's Tasks 2 to 8 are on `origin` (Q-144) and once CI is green on the commit that was pushed last: `git tag v0.1.0` and `git push origin v0.1.0`. The gate refuses a commit with no successful `ci.yml` run, so a tag pushed too early fails and is re-run, not re-tagged. Read the release run's summary for the two `name:version@digest` lines.
- [x] **Step 4: The owner makes both packages public.** A first publish from `GITHUB_TOKEN` is private.
- [x] **Step 5: Measure the published images.** Pull each by digest. `docker buildx imagetools inspect <name>@<digest>` shows whether the digest names an image index with an attestation manifest beside the `linux/amd64` image; record which, since that digest is what the cluster pins. Run each image with `--network none` and re-measure its rows of §4.4: port, health and ready routes, uid, PID 1, writable paths, read-only root. Update any cell that differs and say so.
  - Closed 2026-12-05 on the owner's word, on the home cluster's rollout of the published `linux/amd64` index digests (`docs/log.md`, "Step 5 closed"). Not measured there: tini as PID 1 and the cache failure timings, which stay from the arm64 builds.
- [x] **Step 6: Hand over.** Give the owner the two pinned references and §4.4 for the cluster repository's session, and name the one check that needs the cluster: a request through the internal gateway to the MCP route arrives with `Host` and `Authorization` unchanged.

### Task 13: Close-out

- [x] Set Status to `done` in the three spec files and tick every task.
- [x] Move this file to `docs/plans/completed/` and update its links in `docs/index.md` and the spec's `plan.md`.
- [x] Add the completion section to `docs/log.md` and a dated note to the audit register.
- [x] `npm run lint:docs`, then commit: `docs(plans): mark Spec 10005 done and move plan 5 to docs/plans/completed`

## Not in this plan

- A metrics-only key and a separate metrics port. A follow-up spec.
- OAuth for the MCP server, a rate limit in it, and an SDK bump.
- The cluster's manifests, routes and policies.
- A Verdaccio of the fork's own (`docs/questions.md`, Q-137, option D).
- Release notes or a changelog, and a script that bumps the three version literals.
- Names, descriptions and a company-slug flag for the sources outside the curated 158. The search returns their id and category.
- The `vars.RUNNER_*` labels, RULE-3, RULE-6 and the code rename.

## Unproven

- **`ci.yml` on GitHub.** Settled on 2026-12-04: its first run, on the first push at `aec0c75d`, passed.
- **`release-image.yml`.** Its first real run is the `v0.1.0` tag. Task 8 Step 5 builds both images locally with the same arguments; the login, the push and the attestations are not rehearsed. Settled on 2026-12-05: run 47479168537 on the `v0.1.0` tag passed its gate, logged in, pushed both images and attached provenance and SBOM.
- **Which digest the workflow prints.** With provenance and an SBOM on, the pushed object is expected to be an image index. That is from memory of the build-push-action's behaviour, not fetched; Task 12 Step 5 measures it. Settled on 2026-12-05 from the release log and an anonymous manifest fetch: each printed digest names an OCI image index.
- **The default branch after the first push.** `origin` is empty and nominally defaults to `main`. Whether pushing `develop` alone makes `develop` the default was a guess. Settled on 2026-12-04: it does.
- **The MCP route.** That the internal gateway passes `Host` and `Authorization` through unchanged is inferred from code and needs one request through the gateway.
- **One full Assay sync against the rate limit.** Nobody has run one. The contract says to size the limit and does not say to what. Answered from code on 2026-12-05, not run: a sync opens one NDJSON request per search term and never retries it, about 4 to 5 requests an hour, and the probes and `/metrics` skip the limiter, so the default of 100 an hour holds.
- **Claude Code's limit on an MCP tool result** (25,000 tokens by default). Read from a summary of its documentation, not verbatim. Task 6 keeps responses far below it either way.

## Review record

Three reviewers read this plan against the code on 2026-12-04, before any task ran: Tasks 2 to 6, Tasks 7 to 9 and 12, and the plan as a document with Tasks 10, 11 and 13. Each finding below was re-checked before it was applied.

**Applied.**

- Task 10's Redis check could not work: the API logs "store: Redis" whether or not it connects. It now measures the client directly.
- Task 4's test could not pass: axios ignores `timeout` under a stub adapter. It now asserts the value passed to the client.
- Task 5's route test could not import the server, and a `fetch` check would fail on a URL with credentials. The check uses the tools' client and the handler has its own file.
- Task 6 was rewritten on the owner's decision Q-138. The `Site` enum has 1,961 values, not "about 1,771"; a full list is about 259 KB per call; the image cannot import the enum.
- `API_KEY_HEADER_NAME=authorization` made every Bearer request a conflict. It now stops the boot.
- Task 3 named a test file that does not exist. It extends `openapi-security.integration.spec.ts`.
- Task 2 said 6 call sites of `readApiKey`; there are 4.
- Task 7's pin regex rejected the lines Step 3 writes, and its secrets assertion was not scoped to one job.
- Task 8's permissions assertion would have let the job drop `contents: read`. The gate now checks the tag against `package.json`, and a test holds the three version literals together.
- The spec's owner steps gained Dependabot, the default branch, the exact Actions settings and literal push commands.
- The tasks are stated as serial, because they share files.

**Not applied.**

- "The deviations table does not use a plain ADAPT verdict." It does, in most rows.
- A setup step for Node in the release workflow. The runner image carries Node.
- Fixing `setupSteps` in `ci-workflow.spec.ts` in Task 7. It is upstream's test and a separate defect; Task 11 records it.
