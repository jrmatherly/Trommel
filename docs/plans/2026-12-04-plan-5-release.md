# Release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task, as for plans 1 to 4. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the fork a release it can deploy: two images published from a version tag, a CI that depends on no upstream repository, an API key the cluster's scraper can send, an MCP server fit to run, and a written deployment contract.

**Architecture:** One new function resolves the API key from either header, and every reader calls it, so the conflict rule lives in one place. The MCP fixes stay inside `apps/mcp`. The release workflow follows Assay's `release-image.yml`: a gate script, names derived from the repository, pinned actions. Each workflow rule is held by a script test that reads the YAML as text, as `scripts/__tests__/ci-workflow.spec.ts` already does.

**Tech Stack:** TypeScript, NestJS, Jest, GitHub Actions, Docker Buildx, bash for the one gate script. No new dependency.

**Spec:** [`.specify/specs/10005-release/`](../../.specify/specs/10005-release/spec.md). Section numbers below (§4.1 and so on) are the spec's.

## What changes, and the order

| Task | Builds | Phase | Depends on | Upstream files touched |
| --- | --- | --- | --- | --- |
| 1 | Spec folder 10005 | done | — | 0 |
| 2 | Key resolver, Bearer, both-headers 400 | A | 1 | 4 in `apps/api/src/auth/` |
| 3 | Bearer in the OpenAPI document and the README | A | 2 | `openapi.ts`, `README.md` |
| 4 | MCP timeout | A | 1 | `apps/mcp/src/tools.ts` |
| 5 | MCP `GET /ready` | A | 4 (its timeout parser) | `apps/mcp/src/index.ts` |
| 6 | MCP source list and drift test | A | 1 | `apps/mcp/src/tools.ts`, `index.ts` |
| 7 | `ci.yml` without the registry action, actions pinned | B | 1 | `ci.yml`, `ci-workflow.spec.ts` |
| 8 | `release-image.yml`, `check-release.sh` | B | 1 | 0 (new files) |
| 9 | Upstream's two workflows removed | B | 8 | 2 removed |
| 10 | Four measurements | C | 2 to 6 | 0 |
| 11 | Deployment contract | C | 10 | `docs/DEPLOYMENT.md` |
| 12 | Owner steps | D | all above | 0 |
| 13 | Close-out | E | 12 | 0 |

Tasks 2, 4, 6, 7 and 8 are independent of each other. Each task ends in one commit, made when the owner asks.

## Global Constraints

- Every command runs as `mise exec node@26 -- <command>` from the repo root in a shell where `node -v` is not 26.14.0.
- Never run a `*.e2e-spec.ts`, never set `EVER_JOBS_E2E`, and never send a request to a real job site.
- A container runs with `--network none` and no `-p`, or on a network made with `docker network create --internal`. Probe it with `docker exec <name> node -e "fetch(...)"`. A probe of the API's search route sends a body that fails validation (`{"resultsWanted":"x"}`), so no search starts.
- Never read or name `.env`, `jobs.env` or `hust.env` in a command. A key is compared by hash and never printed. Test keys are made up in the test or the command.
- TypeScript only under `apps/`, `packages/` and `scripts/`. The gate script is bash under `.github/scripts/`, which the hook does not cover.
- Each task that edits an upstream-owned file adds a row to `docs/upstream-review/deviations.md` (columns `Upstream | Ours | Since | Verdict for an upstream change | Recorded in`).
- Log entries go under the existing `## 2026-12-04 — Spec 10005: release` header of `docs/log.md` as a `###` section, or under a new dated header on a later day. `npm run lint:docs` passes after any change under `docs/` or `.specify/`.
- A commit message goes in a file and is passed with `git commit -F`. Conventional Commits; scope is the package or area (`api`, `mcp`, `ci`, `docs`).
- The baseline at the start, measured at `24645c99`: type check 0 errors; `test:scripts` 26 suites, 388 tests; `test:core` 190 suites, 6,884 tests; CLI and MCP 19 suites, 240 tests. Re-measure before Task 2. A count may rise and never fall.
- No hostname, namespace or tracker key of the owner's cluster goes into a tracked file. The repository is public.

## Review Focus

Ways this change goes wrong. Each has a test in the task named.

1. **Authentication and rate limiting disagree about the key.** The guard learns Bearer and the tracker does not, so a Bearer caller is counted by address. Task 2 has one resolver and a test that both headers give the same tracker.
2. **Bearer becomes a second chance.** A wrong key header falls through to a valid Bearer. Task 2's table test has that row, and it must answer 400.
3. **The 400 leaks out of the guarded routes.** A probe with both headers, or any request with auth off, answers 400. Task 2 tests `/health` and auth off.
4. **The tracker throws on a conflict** and turns a 400 into a 500. Task 2 tests that it returns the address.
5. **A key reaches a message or a log.** Task 2 asserts the 400 body holds neither value. Task 10 reads every logger.
6. **`/ready` fails closed forever.** A slow API makes the MCP pod unready and it is never restarted, which is the intent; but a `/ready` that hangs past the probe timeout looks like a dead process. Task 5 bounds the check at 5 s and tests it.
7. **The release workflow publishes from the wrong ref.** A manual run from a branch pushes an image tagged with a branch name. Task 8's gate script refuses it, and its test runs the script against bad refs.
8. **A removed workflow comes back in an upstream port.** Task 9 adds a test that fails when either file exists.

---

### Task 2: One key resolver, Bearer, both headers refused

**Files:**
- Create: `apps/api/src/auth/request-key.ts`, `apps/api/src/auth/__tests__/request-key.spec.ts`
- Modify: `apps/api/src/auth/api-key.guard.ts`, `gql-throttler.guard.ts`, `docs-gate.ts`, `include-raw-access.ts`, their specs under `apps/api/src/auth/__tests__/`, `docs/upstream-review/deviations.md`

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

- `kind: 'key'` with `value: ''` is a Bearer with an empty token: present and invalid.
- A non-string header (a repeated header arrives as an array) is `kind: 'key'` with a value no key matches, as `keyListIncludes` already treats it.

- [ ] **Step 1: Re-measure the baseline** with the four commands in Global Constraints. Record the counts in the task report.
- [ ] **Step 2: Write `request-key.spec.ts`** with one case per row of the spec's §4.2 table, plus: the scheme matched as `bearer`, `BEARER` and `Bearer`; `Basic abc` ignored; a custom `API_KEY_HEADER_NAME`; an undefined request gives `none`; `requireSingleKey` throws `BadRequestException` whose message names both header names and contains neither key.
- [ ] **Step 3: Run it.** `npx jest --testPathPatterns apps/api/src/auth/__tests__/request-key`. Expected: FAIL, module not found.
- [ ] **Step 4: Write `request-key.ts`.** Read the key header by `config.get('auth.headerName', 'x-api-key')` lower-cased. Read `authorization`, match `/^Bearer(?:\s+(.*))?$/i` on the trimmed value. Both present is `conflict`. Run Step 3's command. Expected: PASS.
- [ ] **Step 5: Replace `readApiKey`.** Its callers are `ApiKeyGuard.canActivate`, `assertAdminApiKey`, `assertIncludeRawAllowed` and `docsGate` (confirm with `codegraph explore "readApiKey"`, expected 6 call sites in 3 files). Each calls `requireSingleKey`. Delete `readApiKey` and its export once nothing imports it. In `docsGate`, which answers through `res` and does not throw, catch the `BadRequestException` and send its status and body the way it sends the 403.
- [ ] **Step 6: Change `GqlThrottlerGuard.getTracker`** to call `resolveRequestKey`: `kind: 'key'` with a value in `auth.apiKeys` gives `key:<sha256>`, anything else gives `req.ip`. It no longer reads the header itself.
- [ ] **Step 7: Extend the existing specs.** In `api-key.guard.spec.ts`: Bearer alone passes on a standard and an admin route; both headers answer 400 on each; a probe route with both headers passes; auth off with both headers passes. In `gql-throttler.guard.spec.ts`: the same key through either header gives the same tracker; both headers gives the address and does not throw. In `docs-gate.spec.ts` and `include-raw-access.spec.ts`: one Bearer case and one conflict case each.
- [ ] **Step 8: Run the baseline.** Expected: type check 0 errors, `test:core` passes with a higher test count.
- [ ] **Step 9: Live check.** Build `docker build -t trommel-api:plan5 .`, run it with `--network none`, `ENABLE_API_KEY_AUTH=true` and one made-up 32-character key. From inside: `/metrics` with Bearer answers 200; a search POST with `{"resultsWanted":"x"}` answers 400 with Bearer alone (validation), 400 with both headers and a body that names both headers, 403 with neither; `/health` with both headers answers 200. Then run with `ENABLE_API_KEY_AUTH=false`: the bad-body POST with both headers answers 400 from validation, not from the key check (the message is about `resultsWanted`).
- [ ] **Step 10: Add the deviation row.** Upstream: the key is read from the configured header only, in `readApiKey` and again in the throttler. Ours: `resolveRequestKey` in `request-key.ts` is the only reader; Bearer is accepted; both headers answer 400. Verdict: ADAPT a port that touches any of the four files by hand, keeping every key read on the resolver.
- [ ] **Step 11: Commit.** `feat(api): accept the API key as a Bearer credential and refuse a request with both`

Unit: Steps 2, 7, 8. Live: Step 9.

### Task 3: Bearer in the OpenAPI document and the README

**Files:**
- Modify: `apps/api/src/openapi.ts`, its spec (find it with `ls apps/api/src/__tests__ | grep -i openapi`; create `apps/api/src/__tests__/openapi.spec.ts` if there is none), `README.md`, `docs/upstream-review/deviations.md`

- [ ] **Step 1: Write the failing test.** Build the document with `buildOpenApiConfig` and assert `components.securitySchemes` holds the existing `api-key` scheme and a `bearer` scheme of type `http`, and that the top-level `security` array has two entries, one per scheme. Two entries means either satisfies it; one entry with both names would mean both are required, which §4.2 refuses.
- [ ] **Step 2: Add the scheme.** In `openapi.ts`, export `BEARER_SECURITY_SCHEME = 'bearer'`, call `.addBearerAuth({ type: 'http', scheme: 'bearer', description: ... }, BEARER_SECURITY_SCHEME)` and a second `.addSecurityRequirements(BEARER_SECURITY_SCHEME)`. Add one sentence to the description text: send the key in one header, never both. The two `@ApiSecurity(API_KEY_SECURITY_SCHEME)` decorators in `apps/api/src/jobs/health.controller.ts` each get a second decorator for the Bearer scheme.
- [ ] **Step 3: Run the test and the baseline.** Expected: PASS.
- [ ] **Step 4: README.** In the section that shows `x-api-key` (find it with `grep -n "x-api-key" README.md`), add the Bearer form and the both-headers rule in two sentences.
- [ ] **Step 5: Deviation row, lint, commit.** `docs(api): describe both ways to send the API key`

Unit: Step 1. Live: n/a.

### Task 4: MCP timeout to the API

**Files:**
- Modify: `apps/mcp/src/tools.ts`, `apps/mcp/__tests__/tools-api-contract.spec.ts` (or a new `tools-timeout.spec.ts` beside it), `apps/mcp/README.md`, `.env.example` (the fork block at its end), `docs/upstream-review/deviations.md`

**Interfaces:**
- Produces: `export function apiTimeoutMs(env?: NodeJS.ProcessEnv): number` in `tools.ts`. Default 150000. Throws an `Error` that names `EVER_JOBS_MCP_API_TIMEOUT_MS` when the value is set and is not a positive integer.

- [ ] **Step 1: Write the failing tests.** `apiTimeoutMs({})` is 150000; `'200000'` is 200000; `'0'`, `'-1'`, `'12.5'`, `'abc'` and `''` each throw. With Jest fake timers and a stub adapter on the axios instance that resolves after 90 s, a search tool call succeeds; with the variable at `'1000'` it fails with the timeout message `describeRequestError` gives.
- [ ] **Step 2: Implement.** `getClient()` passes `timeout: apiTimeoutMs()`. Call `apiTimeoutMs()` once at start-up in both transports (`main()` in `index.ts`) so a bad value stops the process before it serves, with one line on stderr and exit 1.
- [ ] **Step 3: Run** `npx jest --testPathPatterns apps/mcp`. Expected: PASS, test count above the baseline.
- [ ] **Step 4: Document.** One row in the README's settings table and one commented line in the `.env.example` fork block: the value must be larger than the API's `EVER_JOBS_FANOUT_DEADLINE_MS`. `scripts/__tests__/env-example.spec.ts` must still pass (comments on their own line).
- [ ] **Step 5: Deviation row, commit.** `fix(mcp): wait longer than the API's search deadline`

Unit: Steps 1, 3. Live: n/a, the stub covers it.

### Task 5: MCP `GET /ready`

**Files:**
- Modify: `apps/mcp/src/index.ts`, a new `apps/mcp/__tests__/ready.spec.ts`, `apps/mcp/README.md`, `.deploy/mcp/Dockerfile` (only if its `HEALTHCHECK` should stay on `/health`: it should, so no change is expected), `docs/upstream-review/deviations.md`

**Interfaces:**
- Produces: `export async function checkApiReady(fetchImpl?: typeof fetch, env?: NodeJS.ProcessEnv): Promise<{ ready: true } | { ready: false; reason: string }>` in a place `index.ts` and the test can both import. `reason` is one of `unreachable`, `timeout` or `status <code>`. It never holds a URL, a key or a token.

- [ ] **Step 1: Write the failing tests** against `checkApiReady` with a stub `fetch`: 200 gives ready; 503 gives `status 503`; a rejection gives `unreachable`; a fetch that never settles gives `timeout` after 5 s under fake timers. With `supertest` or a direct handler call: `GET /ready` answers 200 or 503 with `{ status, reason }`, and `GET /health` answers 200 with the stub API down.
- [ ] **Step 2: Implement.** `checkApiReady` calls `GET <EVER_JOBS_API_URL>/health` with `AbortSignal.timeout(5000)` and no key (the API's `/health` is a probe route). Register `app.get('/ready', ...)` beside `/health`, before `app.use('/mcp', guard.middleware)`, so it is outside the guard.
- [ ] **Step 3: Run** `npx jest --testPathPatterns apps/mcp`. Expected: PASS.
- [ ] **Step 4: Live check.** Build the MCP image, run it with `--network none` and a made-up token. From inside: `/health` answers 200, `/ready` answers 503 with `reason` `unreachable`, and the body contains no part of the token.
- [ ] **Step 5: README row, deviation row, commit.** `feat(mcp): add a readiness route that reflects the API`

Unit: Step 1. Live: Step 4.

### Task 6: MCP source list and drift test

**Files:**
- Modify: `apps/mcp/src/tools.ts`, `apps/mcp/src/index.ts`, `apps/mcp/README.md`, `docs/upstream-review/deviations.md`
- Create: a script spec, `scripts/__tests__/mcp-sources.spec.ts`, and whatever the chosen mechanism needs

**What is there today (read 2026-12-04):** `SOURCES` in `tools.ts:340` is a hand-written array of 158 `SourceInfo` rows (`name`, `id`, `type`, `requires_company_slug`, `description`). `list_sources`, `compare_sources` and the remote-source filter read it. The `Site` enum in `packages/models/src/enums/site.enum.ts` holds about 1,771 values. `tools.ts:5` says "166+".

- [ ] **Step 1: Write the drift test first.** `scripts/__tests__/mcp-sources.spec.ts` imports the list the tools serve and the `Site` enum by relative path, and asserts the two id sets are equal, printing the first 20 of each difference. A second test greps `apps/mcp/src/**/*.ts` for `/\b\d{2,5}\+?\s+(sources|job boards)/i` and expects no match. Run it. Expected: FAIL on both.
- [ ] **Step 2: Prototype the two mechanisms and pick one** (`playbooks/prototype.md` in j-mode). Record the choice and the reason in the task report and in `docs/questions.md`.
  - **A. Generated at build time.** A `ts-node` script under `scripts/` writes `apps/mcp/src/sources.generated.ts` from the `Site` enum and each plugin's `@SourcePlugin` metadata (name, category). The 158 hand-written descriptions stay as overrides keyed by id. The drift test also fails when the generated file is stale.
  - **B. Read from the API.** `list_sources` calls the API. Today the only listing route is `GET /api/sources/health`; check what it returns per source before choosing this, and note that the tools then fail when the API is down.
  - Judge on: lines changed in upstream files, whether `type` and `requires_company_slug` can be derived for every source, and whether the MCP image still builds from `.deploy/mcp/Dockerfile` without the plugin packages.
- [ ] **Step 3: Implement the choice.** Remove every source count literal from `apps/mcp/src`. Correct the comment at `index.ts:8` that says the server is stdio only.
- [ ] **Step 4: Run** the drift test, `npx jest --testPathPatterns apps/mcp` and `npm run test:scripts`. Expected: PASS. The existing `apps/mcp/__tests__/tools-remote-sources.spec.ts` must still pass: the remote filter's results may grow and may not lose an id.
- [ ] **Step 5: Live check.** Build the MCP image and call `tools/list` with the token from inside the container. Expected: six tools.
- [ ] **Step 6: Deviation row, commit.** `fix(mcp): list the sources the code has, and test it`

Unit: Steps 1, 4. Live: Step 5.

### Task 7: `ci.yml` without the registry action, every action pinned

**Files:**
- Modify: `.github/workflows/ci.yml`, `scripts/__tests__/ci-workflow.spec.ts`, `docs/CI.md`, `docs/upstream-review/deviations.md`

- [ ] **Step 1: Change the tests first.** In `ci-workflow.spec.ts`: delete the `expect-vip` assertion (near line 80) and change the Test (Core) secrets assertion (near line 108) to expect no secret at all. Add a fork `describe`: every `uses:` in `ci.yml` matches `/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/`, its owner is in an allow-list (`actions`), and the text `ever-co/` does not appear in a non-comment line. Run `npx jest --testPathPatterns scripts/__tests__/ci-workflow`. Expected: FAIL.
- [ ] **Step 2: Delete the 8 `Configure Registry` steps.** Each is the `- name: Configure Registry` block with its `uses:` and four `with:` lines. Confirm with `grep -c configure-registry .github/workflows/ci.yml`: 8 before, 0 after. Leave the `vars.RUNNER_*` labels as they are.
- [ ] **Step 3: Pin the two actions.** Resolve each tag to its commit with `gh api repos/actions/checkout/git/ref/tags/<tag> --jq .object.sha` and the same for `actions/setup-node`, using the newest v7 patch release of each (`gh api repos/actions/checkout/releases/latest --jq .tag_name`). If the object is an annotated tag, dereference it with `gh api repos/<owner>/<repo>/git/tags/<sha> --jq .object.sha`. Write `uses: actions/checkout@<sha> # v7.x.y`. Expected: 9 checkout lines and 8 setup-node lines changed.
- [ ] **Step 4: Run** the spec from Step 1 and `npm run test:scripts`. Expected: PASS. Other tests in the file read job blocks as text, so check none of them matched a deleted line.
- [ ] **Step 5: Docs.** `docs/CI.md` drops any mention of the registry step and says actions are pinned by SHA. Deviation row: upstream calls its registry action and pins by tag; ours does neither; verdict ADAPT, a new upstream job loses its registry step and gets pinned actions, and the test fails otherwise.
- [ ] **Step 6: Commit.** `ci: drop the upstream registry action and pin every action to a commit`

Unit: Steps 1, 4. Live: unverified until a push to `origin` runs CI (Task 12).

### Task 8: `release-image.yml` and `check-release.sh`

**Files:**
- Create: `.github/workflows/release-image.yml`, `.github/scripts/check-release.sh`, `scripts/__tests__/release-workflow.spec.ts`
- Modify: `docs/CI.md`, `docs/index.md` if a new doc is added

**Model:** `../assay/.github/workflows/release-image.yml` and `../assay/.github/scripts/check-release.sh` in the sibling checkout. Take the structure and the pinned SHAs of `docker/setup-buildx-action`, `docker/login-action` and `docker/build-push-action` from it, and re-resolve each SHA against its tag as in Task 7 Step 3 before trusting it. Leave out everything about `NEXT_PUBLIC_*` and the migrate image.

- [ ] **Step 1: Write the test.** `release-workflow.spec.ts` reads the YAML as text (same helpers as `ci-workflow.spec.ts`) and asserts each row of the spec's §4.1 table: the tag trigger and `workflow_dispatch`; top-level `permissions` is `contents: read` and the job adds only `packages: write`; `persist-credentials: false`; both image names built from `${GITHUB_REPOSITORY,,}` with `-api` and `-mcp`; `platforms: linux/amd64` twice; no `:latest`; `provenance: mode=max` and `sbom: true` twice; every `uses:` pinned to a 40-character SHA; `cancel-in-progress: false`; the API build names `file: ./Dockerfile` and `target: runtime`, the MCP build `file: ./.deploy/mcp/Dockerfile`; the summary step prints both digests. A second block runs `check-release.sh` with `child_process.spawnSync`: `v0.1.0` prints `version=0.1.0` and exits 0; `v0.1`, `v0.1.0-rc1`, `0.1.0`, `develop` and an empty ref exit 1. Expected: FAIL, no such file.
- [ ] **Step 2: Write `check-release.sh`.** Assay's script without the `APP_URL` check: `set -euo pipefail`, the regex `^v([0-9]+)\.([0-9]+)\.([0-9]+)$` on `REF_NAME`, the reason on stderr.
- [ ] **Step 3: Write the workflow.** One job, `ubuntu-latest`, `timeout-minutes: 60`. Steps: checkout, gate, name the images into `GITHUB_ENV`, Buildx, GHCR login with `GITHUB_TOKEN`, build and push the API image, build and push the MCP image with its own cache scope, write both `name:version@digest` lines to `GITHUB_STEP_SUMMARY`. No build argument is needed unless a Dockerfile declares one (`grep -n '^ARG' Dockerfile .deploy/mcp/Dockerfile` printed none on 2026-12-04).
- [ ] **Step 4: Run** the spec and `npm run test:scripts`. Expected: PASS.
- [ ] **Step 5: Build both images locally with the workflow's arguments.** `docker buildx build --platform linux/amd64 --target runtime -f Dockerfile -t trommel-api:plan5 .` and `docker buildx build --platform linux/amd64 -f .deploy/mcp/Dockerfile -t trommel-mcp:plan5 .`. Expected: both succeed. On an arm64 host the amd64 build runs under emulation and is slow; say so in the report and how long it took.
- [ ] **Step 6: `docs/CI.md`** gains a section on the release: how to cut one, what it publishes, where the digests appear.
- [ ] **Step 7: Commit.** `ci: publish the API and MCP images on a version tag`

Unit: Steps 1, 4. Live: Step 5; the workflow itself is unverified until a tag is pushed (Task 12).

### Task 9: Remove upstream's publish and deploy workflows

**Files:**
- Delete: `.github/workflows/docker-build-publish.yml`, `.github/workflows/deploy-do-prod.yml`
- Modify: `scripts/__tests__/release-workflow.spec.ts`, `docs/upstream-review/deviations.md` (the existing row on these two workflows), `docs/CI.md`, `docs/DEPLOYMENT.md`

AGENTS.md rule 9 forbids deleting a user-authored file. These two are upstream's, they cannot run here, the owner decided on 2026-12-03 that the fork drops them, and git keeps them. Assay removed its upstream workflows the same way.

- [ ] **Step 1: Add the test.** In `release-workflow.spec.ts`: neither file exists, and no file under `.github/workflows/` contains `ghcr.io/ever-jobs` or `DO_ENABLED`. Expected: FAIL.
- [ ] **Step 2: Remove them** with `git rm`. Keep `.deploy/k8s/k8s-manifest.prod.yaml`: `scripts/__tests__/shipped-defaults.spec.ts:77` reads it.
- [ ] **Step 3: Find every mention.** `grep -rn "docker-build-publish\|deploy-do-prod" --include='*.md' --include='*.ts' --include='*.yml' . --exclude-dir=node_modules --exclude-dir=.git`. Correct each live doc. `docs/log.md` and `docs/plans/completed/` are history and stay.
- [ ] **Step 4: Rewrite the deviations row** that begins "`docker-build-publish.yml` pushes both images": "Not built yet" becomes what Task 8 built, and the verdict becomes SKIP any upstream change to either file; the test fails if one comes back.
- [ ] **Step 5: Run** `npm run test:scripts` and `npm run lint:docs`. Expected: PASS.
- [ ] **Step 6: Commit.** `ci: remove the upstream publish and deploy workflows`

Unit: Steps 1, 5. Live: n/a.

### Task 10: Four measurements

No file under `apps/` or `packages/` changes. Results go in the spec's §4.4 (Task 11) and in a `###` section of `docs/log.md`, each labelled measured or read from code.

- [ ] **Step 1: Redis URL form.** `docker network create --internal trommel-plan5`. Start `redis:8-alpine` on it with `--requirepass <made-up>`. Start `trommel-api:plan5` on the same network with `ENABLE_CACHE=true`, auth on, and `REDIS_URL` in each form in turn: `redis://default:<password>@redis:6379`, `redis://:<password>@redis:6379`, and one with a wrong password. For each, read the boot log for the cache line and probe `/health`. Record which forms connect, what a wrong password logs, and confirm by `grep` on the log that the password does not appear in it. Remove the containers and the network.
- [ ] **Step 2: Read-only root.** Run each image with `--network none --read-only --cap-drop ALL`. For the API add `--tmpfs /tmp --tmpfs /app/data --tmpfs /app/logs`. Record whether `/health` answers 200 and, if not, the path the error names. Repeat the API without each tmpfs in turn to find which are needed.
- [ ] **Step 3: Loggers that print request headers.** Read every `Logger` call and interceptor under `apps/api/src` that takes a request (`codegraph explore "LoggingInterceptor HttpExceptionFilter MetricsInterceptor requestContextMiddleware"`, then `grep -rn "headers" apps/api/src --include='*.ts' | grep -v __tests__`). Record each place a header value could reach a log, or that there is none. Read from code; say so.
- [ ] **Step 4: Cache key size.** Read `searchCacheParams` and the cache service (`codegraph explore "searchCacheParams CacheService"`). Record how a key is built and its length for a typical search body. Read from code; say so.
- [ ] **Step 5: Log section, lint, commit.** `docs(spec-10005): record the four deployment measurements`

Unit: n/a. Live: Steps 1, 2.

### Task 11: Deployment contract

**Files:**
- Modify: `.specify/specs/10005-release/spec.md` (§4.4), `docs/DEPLOYMENT.md`, `docs/upstream-review/deviations.md` if `DEPLOYMENT.md` is upstream's

- [ ] **Step 1: Fill in §4.4.** Replace each "to be measured" cell with Task 10's result and its label.
- [ ] **Step 2: `docs/DEPLOYMENT.md`.** Add one fork section that states the two images, how a release is cut, and points at §4.4 for what a deployment must set. Do not copy the table: one copy, in the spec.
- [ ] **Step 3: Audit register.** Add rows under "Found while fixing" in `docs/plans/2026-12-03-audit-findings.md` for what this spec leaves: the MCP server has no rate limit or caller identity, its SDK is one protocol revision behind, the scraper's key is full access, and `/metrics` shares the API's port.
- [ ] **Step 4: Lint, commit.** `docs(spec-10005): state what a deployment must set`

### Task 12: Owner steps

Each push and each tag needs its own yes from the owner. The agent prepares and checks; the owner acts.

- [ ] **Step 1: Before the push.** Run the whole baseline once more and the docs lint. Report the counts. List the repository settings from the spec's §6 item 1 for the owner to apply.
- [ ] **Step 2: First push** of `develop`, on the owner's word. Then bind CI status and read the first run. A red job is fixed in a new commit before any tag.
- [ ] **Step 3: Tag `v0.1.0`**, on the owner's word, once CI is green. Read the release run's summary for the two `name:version@digest` lines.
- [ ] **Step 4: The owner makes both packages public.**
- [ ] **Step 5: Measure the published images.** Pull each by digest, run it with `--network none`, and re-measure its rows of §4.4: port, health and ready routes, uid, PID 1, writable paths, read-only root. Update any cell that differs and say so.
- [ ] **Step 6: Hand over.** Give the owner the two pinned references and §4.4 for the cluster repository's session, and name the one check that needs the cluster: a request through the internal gateway to the MCP route arrives with `Authorization` unchanged.

### Task 13: Close-out

- [ ] Set Status to `done` in the three spec files and tick every task.
- [ ] Move this file to `docs/plans/completed/` and update its links in `docs/index.md` and the spec's `plan.md`.
- [ ] Add the completion section to `docs/log.md` and a dated note to the audit register.
- [ ] `npm run lint:docs`, then commit: `docs(plans): mark Spec 10005 done and move plan 5 to docs/plans/completed`

## Not in this plan

- A metrics-only key and a separate metrics port. A follow-up spec.
- OAuth for the MCP server, a rate limit in it, and an SDK bump.
- The cluster's manifests, routes and policies.
- A Verdaccio of the fork's own (`docs/questions.md`, Q-137, option D).
- The `vars.RUNNER_*` labels, RULE-3, RULE-6 and the code rename.

## Unproven

- **`ci.yml` on GitHub.** It has never run on `origin`. Task 12 Step 2 is its first run.
- **`release-image.yml`.** Its first real run is the `v0.1.0` tag. Task 8 Step 5 builds both images locally with the same arguments; the login, the push and the attestations are not rehearsed.
- **The MCP route.** That the internal gateway passes `Host` and `Authorization` through unchanged is inferred from code and needs one request through the gateway.
- **One full Assay sync against the rate limit.** Nobody has run one. The contract says to size the limit and does not say to what.
- **Which source-list mechanism Task 6 picks.** Decided by prototype in the task.
