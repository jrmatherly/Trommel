# Spec 10005 — Release

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10005 |
| Status       | accepted |
| Area         | Release workflow, CI, API key auth, MCP server, deployment contract |
| Last updated | 2026-12-04 |

## 1. Problem

The fork cannot be released or deployed as it stands.

- **No release path.** `docker-build-publish.yml` runs only in upstream's repositories and names `ghcr.io/ever-jobs/*`. `deploy-do-prod.yml` targets upstream's cluster. Nothing in the fork builds an image from a tag. The owner decided on 2026-12-03 that the fork publishes two images on a `v<major>.<minor>.<patch>` tag, for `linux/amd64`, to its own GHCR path, and that his cluster repository deploys them pinned as tag and digest (`docs/upstream-review/deviations.md`, the row on the two workflows).
- **CI depends on an upstream repository.** `ci.yml` calls `ever-co/ever-gauzy/.github/actions/configure-registry` in 8 jobs. The action points `npm ci` at upstream's internal Verdaccio cache when a job runs on upstream's self-hosted runners. On the fork every use is a no-op: with `VERDACCIO_REGISTRY` unset it resets three files, prints one line and exits 0 (read from the action's source at the pinned commit `aa4ee199`, not run). Every other action in `ci.yml` is pinned by tag, which Spec 10003 left for the first push.
- **The cluster's metrics scraper cannot authenticate.** A Prometheus Operator ServiceMonitor can send an `Authorization` header and cannot send a custom one. The API reads its key from `x-api-key` only and answers 403 to `Authorization: Bearer <key>` (measured on the Spec 10003 image). The owner decided on 2026-12-04 that the API accepts its key as a Bearer credential too, on every route that needs a key, and refuses a request that carries both.
- **The MCP server is not fit to deploy.** The owner decided on 2026-12-04 that it is published and deployed, with a route on the cluster's internal gateway. Three defects stand in the way, each confirmed in code:
  - Its HTTP timeout to the API is 60 s (`apps/mcp/src/tools.ts:117`) and the API's search deadline is 120 s (`apps/api/src/config/search-config.ts:11`). A wide search fails in the MCP server at 60 s while the API keeps scraping, and a caller that retries starts a second search.
  - `GET /health` checks nothing, so the pod reports ready when the API is unreachable.
  - `list_sources` and `compare_sources` answer from a hand-copied list in `tools.ts`. The file says "166+" sources; the `Site` enum holds about 1,771.
- **The deployment has no written contract.** The cluster repository needs each image's port, health path, user, writable paths and required settings, measured on the image that is published.

## 2. Scope

1. **A release workflow**, `.github/workflows/release-image.yml`, that builds and pushes both images on a version tag and prints each as `name:version@digest` (§4.1).
2. **Upstream's publish and deploy workflows are removed**: `docker-build-publish.yml` and `deploy-do-prod.yml`. `.deploy/k8s/k8s-manifest.prod.yaml` stays, because `scripts/__tests__/shipped-defaults.spec.ts` reads it.
3. **`ci.yml` depends on no upstream repository.** The 8 `configure-registry` steps are deleted, and every remaining action in `ci.yml` is pinned to a commit SHA with the version in a trailing comment.
4. **Bearer support in the API** (§4.2): one function resolves the key, and the guard, the admin check, the include-raw gate, the docs gate and the rate-limit tracker all use it.
5. **Three MCP server fixes** (§4.3): a timeout that outlasts the API's deadline, a readiness route that reflects the API, and a source list that matches the code.
6. **Four measurements** the deployment waits on (§5, Task 10): the Redis URL form against a password-protected Redis 8, a read-only root filesystem on each image, whether any logger prints request headers, and the size of a cache key.
7. **The deployment contract** (§4.4), filled in from those measurements and re-measured on the published images.
8. **The owner's steps** (§6): repository settings, the first push, the first tag, and making the two packages public.

Every changed upstream file gets a row in `docs/upstream-review/deviations.md`.

## 3. Non-goals

- **A metrics-only key, and a separate metrics port.** The scraper starts on a full-access key (owner, 2026-12-04). Both are a follow-up spec.
- **OAuth for the MCP server.** It keeps its static bearer token. A client that accepts only OAuth cannot connect.
- **A rate limit or per-caller identity in the MCP server.** Recorded in the audit register.
- **The MCP SDK's protocol revision.** The lockfile's SDK speaks 2025-11-25; the current specification is 2026-07-28. A dependency bump of its own.
- **The cluster's manifests.** They live in the owner's cluster repository. This spec states what they must set and writes none of them.
- **The `vars.RUNNER_*` runner labels in `ci.yml`.** Unset, each resolves to `ubuntu-latest`.
- **`:latest`, `linux/arm64`, and a release on every push.** The cluster pins a version and its digest.
- **The code rename to Trommel**, RULE-3 (dead User-Agent configuration) and RULE-6 (no linter).
- **A caller for the MCP server inside the cluster.** None exists. The NetworkPolicy admits the gateway only.

## 4. Contracts

### 4.1 Release workflow

| Item | Value |
| --- | --- |
| Trigger | A pushed tag matching `v[0-9]+.[0-9]+.[0-9]+`, and `workflow_dispatch` |
| Gate | `.github/scripts/check-release.sh` exits 1 unless the ref is exactly `v<major>.<minor>.<patch>`. The tag filter is a glob and a manual run can start from any ref, so the script is the gate |
| API image | `ghcr.io/<owner>/<repo>-api`, built from `Dockerfile`, target `runtime`. For this repository: `ghcr.io/jrmatherly/trommel-api` |
| MCP image | `ghcr.io/<owner>/<repo>-mcp`, built from `.deploy/mcp/Dockerfile`. For this repository: `ghcr.io/jrmatherly/trommel-mcp` |
| Naming | Derived in the workflow from `GITHUB_REPOSITORY`, lower-cased. No registry path is written in the file |
| Tags | `<version>` and the commit SHA. No `latest` |
| Platform | `linux/amd64` |
| Attestations | BuildKit provenance (`mode=max`) and an SBOM on each image |
| Permissions | Top-level `contents: read`. The job adds `packages: write` and nothing else |
| Checkout | `persist-credentials: false` |
| Concurrency | One run per ref, never cancelled, so a half-pushed pair is not left behind |
| Actions | Every action pinned to a commit SHA |
| Output | The job summary prints `name:version@digest` for both images |
| Order | The API image is pushed first. If the MCP build fails the run fails, and the tag is re-run or replaced by the next patch version |

The first release is `v0.1.0`, the version in `package.json`.

### 4.2 API key in either header

"The key header" is the header named by `API_KEY_HEADER_NAME`, `x-api-key` by default.

| Request carries | Result where a key is required |
| --- | --- |
| The key header only, valid key | Allowed, as today |
| `Authorization: Bearer <key>` only, valid key | Allowed |
| Both, whether or not the values are equal | 400. The message names both headers and asks for one. It never echoes a key |
| The key header with a wrong key, and no Bearer | 403 on a standard route, 401 on an admin route, as today |
| The key header with a wrong key, and a valid Bearer | 400, by the row above. Bearer is never a second chance |
| `Authorization: Bearer` with an empty token | Treated as a credential that is present and invalid: 403 or 401 |
| `Authorization` with another scheme (`Basic`, `Digest`) | Ignored. Not a credential and not a conflict |
| Neither | 403 or 401, as today |

Rules:

1. One function resolves the key. `ApiKeyGuard`, `assertAdminApiKey`, `assertIncludeRawAllowed`, `docsGate` and `GqlThrottlerGuard.getTracker` call it. No other code reads either header for a key.
2. The scheme name `Bearer` is matched without regard to case.
3. The same key reaches the same rate-limit bucket through either header. The bucket is a SHA-256 of the key today, and stays one.
4. The conflict is refused only where a key is required. A probe route (`/health`, `/ping`, `/ready`) never answers 400 for it, and with `ENABLE_API_KEY_AUTH=false` both headers are ignored as today.
5. The rate-limit tracker never throws. A request with both headers is counted by client address.
6. The comparison stays what it is: SHA-256 digests compared with `timingSafeEqual`, every configured key compared.
7. The OpenAPI document and the README describe both ways to send the key. `tool_manifest.json` has no section on the server's own key and gains none.

Constraint that comes with rule "both is 400": the API must not sit behind a proxy, gateway or mesh that adds its own `Authorization: Bearer` header. Every correct `x-api-key` request would then answer 400.

Callers today: Assay sends the key header only, and so does the MCP server. Neither changes.

### 4.3 MCP server

| Item | Contract |
| --- | --- |
| Timeout to the API | `EVER_JOBS_MCP_API_TIMEOUT_MS`, default 150000. A value that is not a positive integer stops the start with one error line |
| Rule for the deployment | The MCP timeout is larger than the API's `EVER_JOBS_FANOUT_DEADLINE_MS`, so the API answers before the MCP server gives up |
| `GET /health` | Unchanged. Liveness: 200 while the process serves, outside the guard |
| `GET /ready` | New, outside the guard. 200 when the API's `GET /health` answers 200 within 5 s. Otherwise 503 with a body that names the cause and prints no key, token or URL credential |
| `list_sources`, `compare_sources` | Every source id they report exists in the `Site` enum, and every enum value is reported. A script test fails when the two differ. No source count is written as a literal in `apps/mcp` |
| Comments | `apps/mcp/src/index.ts` no longer says the server is stdio only |

How the source list is produced (generated at build time from the enum, or read from the API) is decided in the plan by prototype. The contract is the test.

### 4.4 What the deployment must set

Measured values in this table come from Task 10 and are re-measured on the published images in Task 12. Until then each cell says where its value comes from.

**API image**

| Item | Value | Source |
| --- | --- | --- |
| Port | 3001 | measured, Spec 10003 |
| Liveness and readiness | `GET /health`, `GET /ready`, no key | measured, Spec 10003 |
| User | uid 1000, tini as PID 1 | measured, Spec 10003 |
| Writable paths | `/app/data`, `/app/logs`, `/tmp` | measured, Spec 10003 |
| Read-only root filesystem | to be measured | Task 10 |
| `API_KEYS` | From a secret. Bare values, comma-separated, each at least 8 characters, printable ASCII with no `#`, quote or inner whitespace | Spec 10003 boot check |
| `ENABLE_API_KEY_AUTH`, `RATE_LIMIT_ENABLED` | Unset, so the image defaults (on) apply. Never rendered as an empty string: a blank flag stops the boot | Spec 10003 |
| Rate limit | 100 requests an hour per key by default. Sized to one Assay sync, or raised | Spec 10003 |
| `ENABLE_CACHE`, `REDIS_URL` | `true` and the URL of the namespace's own Redis. The accepted URL form is to be measured | Task 10 |
| `/metrics` | On 3001, not under `/api`. Scraped with `Authorization: Bearer <key>` and nothing else | §4.2 |
| Ingress | No route. The NetworkPolicy admits Assay's namespace, the metrics scraper's namespace and the MCP server | owner, 2026-12-04 |
| In front of it | Nothing that adds an `Authorization` header | §4.2 |

**MCP image**

| Item | Value | Source |
| --- | --- | --- |
| Port | 3002 | measured, Spec 10003 |
| Liveness, readiness | `GET /health`, `GET /ready` | §4.3 |
| User | uid 1000, tini as PID 1 | measured, Spec 10003 |
| Writable paths | None needed | measured on the Spec 10003 image with `--read-only --cap-drop ALL`; re-measured in Task 10 |
| Replicas | One. `get_job_details` reads a 1,000-job memory held in the process | read from code |
| `MCP_HTTP_TOKEN` | From a secret. The server exits 1 off loopback without it | Spec 10002 |
| `MCP_ALLOWED_HOSTS` | The Service names and the route's hostname. Setting it replaces the defaults | Spec 10002 |
| `MCP_ALLOWED_ORIGINS` | Unset, so a request with an `Origin` answers 403. Set only for a browser client | Spec 10002 |
| `EVER_JOBS_API_URL` | The API's Service URL on 3001 | read from code |
| `EVER_JOBS_API_KEY` | A key from the API's `API_KEYS`, sent as `x-api-key` | read from code |
| `EVER_JOBS_MCP_API_TIMEOUT_MS` | Larger than the API's `EVER_JOBS_FANOUT_DEADLINE_MS` | §4.3 |
| Route | One, on the cluster's internal gateway. The server's own token guards it | owner, 2026-12-04 |
| On the route | No policy that strips or replaces `Authorization`, or the server answers 401 to every call. Inferred from `apps/mcp/src/http-guard.ts`; one request through the gateway settles it | Task 12 |
| Egress | DNS and the API on 3001 only | read from code: the server never scrapes |

A tool call that names no source starts a search across every source through the API. The API's concurrent-search limit (8 by default, `apps/api/src/jobs/search-gate.ts:4`) and its rate limit are what bound it.

## 5. Test plan

No task runs a `*.e2e-spec.ts` or sends a request to a real job site. A container runs with `--network none` and no published port, or on a Docker network created with `--internal`, and is probed with `docker exec <name> node -e "fetch(...)"`. A probe of the API uses a body that fails validation, so no search starts.

"The baseline" is the type check with 0 errors, `npm run test:scripts`, `npm run test:core` and Jest on `apps/mcp` and `apps/cli`. A count may rise and never fall. The counts at the start are 26 suites and 388 tests for `test:scripts`, 190 suites and 6,884 tests for `test:core`, and 19 suites and 240 tests for the CLI and MCP (measured at `24645c99`).

| Task | Unit box | Live box |
| --- | --- | --- |
| 1 Spec folder | `npm run lint:docs` passes | n/a |
| 2 Key resolver and Bearer | One spec file for the resolver with a case per row of the §4.2 table. The existing guard, docs-gate, include-raw and throttler specs pass, and each gains a Bearer case. A test proves a valid key gets the same tracker through either header, and that a conflicted request is tracked by address without a throw | On an image built from the commit, auth on with one key: `/metrics` with Bearer answers 200; a search POST with body `{"resultsWanted":"x"}` answers 400 with Bearer alone, 400 with both headers and a message that names both, 403 with neither; `/health` with both headers answers 200. With auth off, both headers answer as neither does |
| 3 Bearer in the docs | A test builds the OpenAPI document and finds both security schemes, each required as an alternative and not together | n/a |
| 4 MCP timeout | Jest on `apps/mcp`: against a stub API that answers after a delay longer than the old 60 s limit under fake timers, the tool call succeeds; with the variable set below the delay it fails with a timeout message; a malformed value stops the start | n/a |
| 5 MCP readiness | Jest: `/ready` answers 200 with a stub API up, 503 with it down or slow, and the 503 body holds no key or token. `/health` still answers 200 with the API down | In the image with `--network none`: `/health` 200 and `/ready` 503 |
| 6 MCP source list | A script test fails when `list_sources` and the `Site` enum differ, and when a count literal appears in `apps/mcp/src` | `tools/list` with the token returns six tools |
| 7 `ci.yml` | `scripts/__tests__/ci-workflow.spec.ts` passes with its two registry assertions replaced by: no `uses:` names a repository outside an allow-list, and every `uses:` ends in a 40-character SHA | Unverified until a push to `origin` runs CI |
| 8 Release workflow | A script test reads `release-image.yml`: the trigger, the permissions, both image names derived from the repository, `linux/amd64`, no `latest`, every action pinned. `check-release.sh` is run against good and bad refs | Both images build locally with the workflow's arguments. Unverified until a tag is pushed |
| 9 Upstream workflows removed | `shipped-defaults.spec.ts` and `ci-workflow.spec.ts` pass. A test fails if either removed file comes back | n/a |
| 10 Measurements | n/a | Redis 8 with a password and the API image on an `--internal` network: the boot log shows the cache connected for each URL form tried, and a wrong password is reported without printing it. Each image with `--read-only` and its writable paths as tmpfs: the health route answers. The logger and cache-key answers are read from code and say so |
| 11 Deployment contract | `npm run lint:docs` passes | n/a |
| 12 Owner steps | n/a | CI is green on `origin`. The workflow summary shows two `name:version@digest` lines. Each published image is pulled and its row of §4.4 re-measured |

Each task that changes docs runs `npm run lint:docs`.

## 6. Owner steps

Each push and each tag needs its own yes.

1. Before the first push, in the repository's settings: restrict the allowed actions to GitHub's own and the ones the two workflows name, require approval for workflow runs from outside contributors, and leave the repository variable `EVER_JOBS_LIVE_E2E` unset.
2. Push `develop`. The first push publishes the full history.
3. When CI is green, push the tag `v0.1.0`.
4. Make the two GHCR packages public. The cluster uses no pull secret.
5. Hand the two pinned references and §4.4 to the cluster repository's session.

## 7. Risks

- **`ci.yml` has never run on GitHub.** The first push is its first run. A failure there is fixed before the tag.
- **A conflict rule that refuses a well-meant client.** A client that sends both headers gets 400. Nothing sends both today (read from Assay's client and the MCP server).
- **Upstream ports to `ci.yml`.** Every upstream change to a job's steps now needs a hand merge. The deviations row says so.
- **A route in front of the MCP server.** One static token guards a tool that can start a full fan-out. The route is on the internal gateway only, and the API's limits bound each call.
