# Spec 10005 — Release

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10005 |
| Status       | done |
| Area         | Release workflow, CI, API key auth, MCP server, deployment contract |
| Last updated | 2026-12-05 |

## 1. Problem

The fork cannot be released or deployed as it stands.

- **No release path.** `docker-build-publish.yml` runs only in upstream's repositories and names `ghcr.io/ever-jobs/*`. `deploy-do-prod.yml` targets upstream's cluster. Nothing in the fork builds an image from a tag. The owner decided on 2026-12-03 that the fork publishes two images on a `v<major>.<minor>.<patch>` tag, for `linux/amd64`, to its own GHCR path, and that his cluster repository deploys them pinned as tag and digest (`docs/upstream-review/deviations.md`, the row on the two workflows).
- **CI depends on an upstream repository.** `ci.yml` calls `ever-co/ever-gauzy/.github/actions/configure-registry` in 8 jobs. The action points `npm ci` at upstream's internal Verdaccio cache when a job runs on upstream's self-hosted runners. On the fork every use is a no-op: with `VERDACCIO_REGISTRY` unset it resets three files, prints one line and exits 0 (read from the action's source at the pinned commit `aa4ee199`, not run). Every other action in `ci.yml` is pinned by tag, which Spec 10003 left for the first push.
- **The cluster's metrics scraper cannot authenticate.** A Prometheus Operator ServiceMonitor can send an `Authorization` header and cannot send a custom one. The API reads its key from `x-api-key` only and answers 403 to `Authorization: Bearer <key>` (measured on the Spec 10003 image). The owner decided on 2026-12-04 that the API accepts its key as a Bearer credential too, on every route that needs a key, and refuses a request that carries both.
- **The MCP server is not fit to deploy.** The owner decided on 2026-12-04 that it is published and deployed, with a route on the cluster's internal gateway. Three defects stand in the way, each confirmed in code:
  - Its HTTP timeout to the API is 60 s (`apps/mcp/src/tools.ts:117`) and the API's search deadline is 120 s (`apps/api/src/config/search-config.ts:11`). A wide search fails in the MCP server at 60 s while the API keeps scraping, and a caller that retries starts a second search.
  - `GET /health` checks nothing, so the pod reports ready when the API is unreachable.
  - `list_sources` and `compare_sources` answer from a hand-copied list in `tools.ts`. The file lists 158 sources and says "166+"; the `Site` enum holds 1,961 (measured). 1,663 plugins are company sources and the list has 15 of them, so a caller cannot find most source ids, and the tool text tells it to omit the source, which starts a search across every source.
- **The deployment has no written contract.** The cluster repository needs each image's port, health path, user, writable paths and required settings, measured on the image that is published.

## 2. Scope

1. **A release workflow**, `.github/workflows/release-image.yml`, that builds and pushes both images on a version tag and prints each as `name:version@digest` (§4.1).
2. **Upstream's publish and deploy workflows are removed**: `docker-build-publish.yml` and `deploy-do-prod.yml`. `.deploy/k8s/k8s-manifest.prod.yaml` stays, because `scripts/__tests__/shipped-defaults.spec.ts` reads it.
3. **`ci.yml` depends on no upstream repository.** The 8 `configure-registry` steps are deleted, and every remaining action in `ci.yml` is pinned to a commit SHA with the version in a trailing comment.
4. **Bearer support in the API** (§4.2): one function resolves the key, and the guard, the admin check, the include-raw gate, the docs gate and the rate-limit tracker all use it.
5. **Three MCP server fixes** (§4.3): a timeout that outlasts the API's deadline, a readiness route that reflects the API, and a source search that reaches every source the code has.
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
- **Release notes, a changelog, and a script that bumps the version.** The version is a literal in `package.json`, `apps/api/src/openapi.ts` and `apps/mcp/src/index.ts`; a test holds the three together and a release bumps them by hand.
- **Names and descriptions for the sources outside the curated list.** The search returns their id and category.
- **`:latest`, `linux/arm64`, and a release on every push.** The cluster pins a version and its digest.
- **The code rename to Trommel**, RULE-3 (dead User-Agent configuration) and RULE-6 (no linter).
- **A caller for the MCP server inside the cluster.** None exists. The NetworkPolicy admits the gateway only.

## 4. Contracts

### 4.1 Release workflow

| Item | Value |
| --- | --- |
| Trigger | A pushed tag matching `v[0-9]+.[0-9]+.[0-9]+`, and `workflow_dispatch` |
| Gate | `.github/scripts/check-release.sh` exits 1 unless the ref is a tag, its name is exactly `v<major>.<minor>.<patch>`, that version equals the one in `package.json`, and `ci.yml` has a successful run, started by a push, for the tagged commit. The tag filter is a glob and a manual run can start from any ref, so the script is the gate. A branch can be named like a version, so the ref's type is checked. The release runs no tests of its own, so it asks GitHub for the CI run, and a tag pushed before CI is green, or on a commit CI never ran on, publishes nothing (owner, 2026-12-04, Q-140) |
| API image | `ghcr.io/<owner>/<repo>-api`, built from `Dockerfile`, target `runtime`. For this repository: `ghcr.io/jrmatherly/trommel-api` |
| MCP image | `ghcr.io/<owner>/<repo>-mcp`, built from `.deploy/mcp/Dockerfile`, target `runtime`, with the repository root as context. For this repository: `ghcr.io/jrmatherly/trommel-mcp` |
| Naming | Derived in the workflow from `GITHUB_REPOSITORY`, lower-cased. No registry path is written in the file |
| Tags | `<version>` and the commit SHA. No `latest` |
| Platform | `linux/amd64` |
| Attestations | BuildKit provenance (`mode=max`) and an SBOM on each image |
| Permissions | Top-level `contents: read`. The job lists exactly `contents: read`, `packages: write` and `actions: read`: a job-level block replaces the top-level one, and the gate reads the CI run |
| Runner | `ubuntu-26.04`, a fixed label |
| Labels | Each image carries `org.opencontainers.image.source`, `.revision` and `.version` |
| Checkout | `persist-credentials: false` |
| Concurrency | One run per ref, never cancelled, so a half-pushed pair is not left behind |
| Actions | Every action pinned to a commit SHA |
| Output | The job summary prints `name:version@digest` for both images. With provenance and an SBOM attached the digest is expected to name an image index; Task 12 measures it, and that digest is what a deployment pins |
| Order | The API image is pushed first. If the MCP build fails the run fails and is re-run: a re-run pushes the same tag names again, and a deployment pins by digest. A release that must not be reused is replaced by the next patch version |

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
| The key header present and empty | Treated as absent, as today |

Rules:

1. One function resolves the key. `ApiKeyGuard`, `assertAdminApiKey`, `assertIncludeRawAllowed`, `docsGate` and `GqlThrottlerGuard.getTracker` call it. No other code reads either header for a key.
2. The scheme name `Bearer` is matched without regard to case.
3. The same key reaches the same rate-limit bucket through either header. The bucket is a SHA-256 of the key today, and stays one.
4. The conflict is refused only where a key is required. A probe route (`/health`, `/ping`, `/ready`) never answers 400 for it, and with `ENABLE_API_KEY_AUTH=false` both headers are ignored as today.
5. The rate-limit tracker never throws. A request with both headers is counted by client address. The key guard runs before the tracker today, so the tracker does not see such a request; the rule holds if that order changes.
6. The comparison stays what it is: SHA-256 digests compared with `timingSafeEqual`, every configured key compared.
7. `API_KEY_HEADER_NAME=authorization` stops the boot with one error line. The key header and the Bearer header would be the same header, and every Bearer request a conflict.
8. The OpenAPI document and the README describe both ways to send the key. `tool_manifest.json` has no section on the server's own key and gains none.

Constraint that comes with rule "both is 400": the API must not sit behind a proxy, gateway or mesh that adds its own `Authorization: Bearer` header. Every correct `x-api-key` request would then answer 400.

Callers today: Assay sends the key header only, and so does the MCP server. Neither changes.

### 4.3 MCP server

| Item | Contract |
| --- | --- |
| Timeout to the API | `EVER_JOBS_MCP_API_TIMEOUT_MS`, default 150000. A value that is not a whole number from 1 to 2147483647 (the largest timer Node accepts) stops the start with one error line |
| Rule for the deployment | The MCP timeout is larger than the API's `EVER_JOBS_FANOUT_DEADLINE_MS`, so the API answers before the MCP server gives up |
| `GET /health` | Unchanged. Liveness: 200 while the process serves, outside the guard |
| `GET /ready` | New, outside the guard. 200 when the API's `GET /health` answers 200 within 5 s. Otherwise 503 with a body that names the cause (`unreachable`, `timeout` or `status <code>`) and prints no key, token or URL credential. The check uses the same HTTP client as the tools, so it works when `EVER_JOBS_API_URL` carries credentials |
| `list_sources`, no `query` | The curated rows, as today (158, about 21 KB), with a note that the list is a curated subset |
| `list_sources`, with `query` | Searches every source id the code has, and the names of the curated rows, without regard to case. At most 50 rows, with the number matched and whether the result was cut |
| The full id list | A generated file committed under `apps/mcp/src`, one entry per `Site` value with its category. The image does not carry the `Site` enum, so the server cannot import it. A script test fails when the file and the enum differ, and when a curated id is not in the enum |
| Source counts | None is written as a literal in `apps/mcp/src` or `apps/mcp/README.md`. The same test fails on one |
| The `source` argument | Its description says to name a source where one is known and that omitting it searches every source and takes much longer |
| `compare_sources`, the `everjobs://sources` resource | Unchanged: the curated rows |
| Comments | `apps/mcp/src/index.ts` no longer says the server is stdio only |

The owner chose this over a full list on every call (`docs/questions.md`, Q-138). All 1,961 rows are about 259 KB, estimated from today's rows; Anthropic's guidance on tools for agents says to prefer a search tool to a list-everything tool; and Claude Code limits an MCP tool result to 25,000 tokens by default (read from a summary of its documentation).

### 4.4 What the deployment must set

Measured values in this table come from Task 10, on images built locally for arm64 from the release commit's code, and the image rows (probes, user, writable paths, read-only root; the port is implied by the probes answering) were re-measured on the published `linux/amd64` images in Task 12, on the home cluster's rollout on 2026-12-05 (`docs/log.md`, "Step 5 closed"): the probes, uid 1000, the read-only root with only a `/tmp` emptyDir for the API and none for the MCP server, and a cache write and hit through Redis 8 all held. Not re-measured there, and still from the arm64 builds: tini as PID 1, and the cache failure timings of the `REDIS_URL` row. Each cell says where its value comes from. The full results are in `docs/log.md`, "Four measurements for the deployment".

**API image**

| Item | Value | Source |
| --- | --- | --- |
| Port | 3001 | measured, Spec 10003 |
| Liveness and readiness | `GET /health`, `GET /ready`, no key | measured, Spec 10003 |
| User | uid 1000, tini as PID 1 | measured, Spec 10003 |
| Writable paths | None needed to start and answer the probes. Without `--read-only` the image's user can write `/app/data`, `/app/logs` and `/tmp`. The sqlite job store (only with `EVER_JOBS_STORE=sqlite`, which requires `EVER_JOBS_STORE_SQLITE_PATH`) creates the directory of its database file; `/app/data` is the directory the image makes for it, and with a read-only root that means a volume there writable by uid 1000. Nothing under `apps/api/src` writes to `/app/logs` | measured, Task 10 and Spec 10003; the two uses read from code |
| Read-only root filesystem | Starts and answers its probes. With `--read-only --cap-drop ALL` and no writable mount, `/health` and `/ready` answer 200, with the default in-memory job store and no file logging. No search was run, so whether one writes to `/tmp` is not measured: mount a writable `/tmp`. A volume over `/app/data` or `/app/logs` must be writable by uid 1000; on Docker a plain tmpfs there is root-owned and is not. Whether a Kubernetes volume needs `fsGroup` is checked in the cluster | measured, Task 10 |
| `API_KEYS` | From a secret. Bare values, comma-separated, each at least 8 characters, printable ASCII with no `#`, quote or inner whitespace. The boot stops on an entry that breaks either rule | Boot check: the character set since Spec 10003, the length since Q-139 |
| `ENABLE_API_KEY_AUTH`, `RATE_LIMIT_ENABLED` | Unset, so the image defaults (on) apply. Never rendered as an empty string: a blank flag stops the boot | Spec 10003 |
| Rate limit | 100 requests an hour per key by default. Sized to one Assay sync, or raised | Spec 10003 |
| `ENABLE_CACHE`, `REDIS_URL` | `true` and the URL of the namespace's own Redis, from a secret. Both `redis://default:<password>@<host>:6379` and `redis://:<password>@<host>:6379` work against Redis 8. Percent-encode the password: since Spec 10006 a URL that does not parse as `redis://` or `rediss://` with a host, an empty or numeric path and no query or fragment stops the boot with `REDIS_URL is not a valid redis:// or rediss:// URL (value not shown)`, and the URL is never printed. The check runs whatever `ENABLE_CACHE` says, and a value of only spaces means no Redis. The API connects on the first cached search, not at boot, so a URL that parses and is wrong does not show in the boot log, `/health` or `/ready`. It costs time and never a hang: each cache read and write waits at most `CACHE_OP_TIMEOUT_MS` (2,000 ms by default), a read past it is a miss and the search runs uncached, and the store's errors are logged at warn once a minute per message, without the URL. Measured on the builder stage of an image built from Spec 10006's Task 3 commit: a wrong password or a host that does not resolve cost 2,003 to 2,004 ms on the first call and 2 to 3 ms after it; with Redis stopped after a good start each call failed in under 1 ms; a good URL took 8 ms. So with Redis wrong or down a search answers as with the cache off, up to two limits slower. `ever_jobs_cache_timeouts_total{op}` counts the calls that reached the limit. After a deployment, run one small single-source search that completes and count the keys in Redis: one `keyv::keyv:everjobs:*` key is expected (read from code). A search that is incomplete, fails on its single source or returns more than `EVER_JOBS_CACHE_MAX_JOBS` raw jobs (5,000 by default; `0` never caches) is not cached, so no key after a wide search proves nothing | measured, Spec 10006 Task 3 (arm64, the builder stage, Redis 8 on an `--internal` network); the boot check, Spec 10006 Task 2; which searches are cached read from `apps/api/src/jobs/jobs.controller.ts`; the success path (one key written, a repeat served from the cache, no timeout warning) measured on the published image in the home cluster, 2026-12-05; the failure timings are arm64 only |
| `CACHE_OP_TIMEOUT_MS` | Unset (2,000 ms). Lower it if a cache outage should cost a search less; a value that is not a whole number from 1 to 60000 stops the boot | Spec 10006 §4.2 |
| `EVER_JOBS_CRAWL_CONTACT` | `https://github.com/jrmatherly/Trommel/issues`. It is inserted into the default User-Agent, which names `Trommel/1.0` and links to `docs/CRAWLER.md`, so a site operator can reach whoever maintains the crawler. Never a personal e-mail | Q-143, option E; Q-145; Spec 10006 §4.3 |
| `EVER_JOBS_CRAWL_FROM` | Unset. It would send a `From:` header with an e-mail address on every request | Q-143; Spec 10006 §4.3 |
| `EVER_JOBS_CRAWL_ROBOTS_TXT` | Unset (`off`) for `v0.1.0` (Q-145). Since Spec 10007 a robots refusal is reason `robots_disallowed` and neutral to the circuit breaker, and since Spec 10008 a Crawl-delay host no longer holds the other sources. With `respect`, five large boards still report `robots_disallowed` on every search, and Lever's `Crawl-delay` still paces its 181 company sources about 180 s, past the default deadline. Decided (Q-150): `respect`, once Spec 10009 is in a tagged release, with the next row | Q-145, Q-150, Specs 10007 to 10009 |
| `EVER_JOBS_FANOUT_DEADLINE_MS` | Only when `EVER_JOBS_CRAWL_ROBOTS_TXT` is `respect` or `crawl-delay`: at least 240000, at most about 420000 (Assay's keyword sync); 300000 decided with `respect` (Q-150), and under the ingress timeout, with `EVER_JOBS_MCP_API_TIMEOUT_MS` (default 150000) raised above it; the shutdown drain follows it (deadline + 30 s by default), so the pod's termination grace period must sit above that. Unset (120000) otherwise | Spec 10007 §4.2, measured with stubs |
| `CAREERJET_AFFID` | Unset. Careerjet's Job Search API terms forbid storing its job data or building a job database, which the sync does, and require fixed declared server IPs. Unset, the plugin returns nothing and sends no request unless a caller passes `auth.careerjet.affId`, which Assay does not | Q-145 |
| `EVER_JOBS_CRAWL_USER_AGENT` | Unset. A custom string is sent as written, without the contact, and one in the `Mozilla/5.0 (compatible; …)` form is matched in robots.txt as `Mozilla` | Spec 10006 §4.3, read from `policy-schema.ts` and `robots.ts` |
| Cache keys | `keyv::keyv:everjobs:<version>:<32 hex>` since 0.14.0 (Spec 10064; 59 characters at a `x.y.z` version of five characters), `keyv::keyv:everjobs:<32 hex>` (52) before, whatever the search. At most one key per distinct fan-out (the exclusion fields and `careerLevels` do not change the key; REST and GraphQL key separately), kept for `CACHE_EXPIRY` seconds (3,600 by default) | the stored form measured, Task 10; the key rule read from `apps/api/src/jobs/search-cache-params.ts`, `jobs.controller.ts` and `jobs.resolver.ts`; the default read from `apps/api/src/config/configuration.ts` |
| Logs | No log line carries a request header value except the request id, which is accepted only as at most 128 characters of `[A-Za-z0-9._:-]`. The access log prints the path with its query string, each search logs its sites, search term and locations, and a 400 from request validation logs the request body, cut to a fixed length, with the values of `auth` and of secret-looking keys replaced by `[REDACTED]` and proxy credentials hidden | read from code, Task 10 |
| `/metrics` | On 3001, not under `/api`. Scraped with `Authorization: Bearer <key>` and nothing else | §4.2 |
| Ingress | No route. The NetworkPolicy admits Assay's namespace, the metrics scraper's namespace and the MCP server | owner, 2026-12-04 |
| In front of it | Nothing that adds an `Authorization` header | §4.2 |

**MCP image**

| Item | Value | Source |
| --- | --- | --- |
| Port | 3002 | measured, Spec 10003 |
| Liveness, readiness | `GET /health`, `GET /ready` | §4.3 |
| User | uid 1000, tini as PID 1 | measured, Spec 10003 |
| Writable paths | None needed. With `--read-only --cap-drop ALL` and no writable mount, `/health` answers 200 and `/ready` answers 503 with no API to reach | measured, Task 10 |
| Replicas | One. `get_job_details` reads a 1,000-job memory held in the process | read from code |
| `MCP_HTTP_TOKEN` | From a secret. The server exits 1 off loopback without it | Spec 10002 |
| `MCP_ALLOWED_HOSTS` | The Service names and the route's hostname. Setting it replaces the defaults | Spec 10002 |
| `MCP_ALLOWED_ORIGINS` | Unset, so a request with an `Origin` answers 403. Set only for a browser client | Spec 10002 |
| `EVER_JOBS_API_URL` | The API's Service URL on 3001 | read from code |
| `EVER_JOBS_API_KEY` | A key from the API's `API_KEYS`, sent as `x-api-key` | read from code |
| `EVER_JOBS_MCP_API_TIMEOUT_MS` | Larger than the API's `EVER_JOBS_FANOUT_DEADLINE_MS` | §4.3 |
| Route | One, on the cluster's internal gateway. The server's own token guards it | owner, 2026-12-04 |
| On the route | No policy that strips or replaces `Authorization`, or the server answers 401 to every call. Measured on the home cluster, 2026-12-05: through the internal gateway, 401 without the token, 403 with an `Origin` header, 200 on `tools/list` with it | Task 12 |
| Egress | DNS and the API on 3001 only | read from code: the server never scrapes |

A tool call that names no source starts a search across every source through the API. The API's concurrent-search limit (8 by default, `apps/api/src/jobs/search-gate.ts:4`) and its rate limit are what bound it.

## 5. Test plan

No task runs a `*.e2e-spec.ts` or sends a request to a real job site. A container runs with `--network none` and no published port, or on a Docker network created with `--internal`, and is probed with `docker exec <name> node -e "fetch(...)"`. A probe of the API uses a body that fails validation, so no search starts.

"The baseline" is the type check with 0 errors, `npm run test:scripts`, `npm run test:core` and Jest on `apps/mcp` and `apps/cli`. A count may rise and never fall. The counts at the start are 26 suites and 388 tests for `test:scripts`, 190 suites and 6,884 tests for `test:core`, and 19 suites and 240 tests for the CLI and MCP (measured at `24645c99`).

| Task | Unit box | Live box |
| --- | --- | --- |
| 1 Spec folder | `npm run lint:docs` passes | n/a |
| 2 Key resolver and Bearer | One spec file for the resolver with a case per row of the §4.2 table. A test that `API_KEY_HEADER_NAME=authorization` fails the boot check. The existing guard, docs-gate, include-raw and throttler specs pass, and each gains a Bearer case. A test proves a valid key gets the same tracker through either header, and that a conflicted request is tracked by address without a throw | On an image built from the commit, auth on with one key: `/metrics` with Bearer answers 200; a search POST with body `{"resultsWanted":"x"}` answers 400 with Bearer alone, 400 with both headers and a message that names both, 403 with neither; `/health` with both headers answers 200. With auth off, both headers answer as neither does |
| 3 Bearer in the docs | A test builds the OpenAPI document and finds both security schemes, each required as an alternative and not together | n/a |
| 4 MCP timeout | Jest on `apps/mcp`: the parser returns the default and a set value and throws on a malformed one; a tool call hands the HTTP client `timeout: 150000` by default and the variable's value when set. The wait itself is not tested: axios does not apply `timeout` under a stub adapter (measured) | In the image, a malformed value exits 1 with one line that names the variable |
| 5 MCP readiness | Jest: the check answers ready on 200, and `status <code>`, `unreachable` or `timeout` otherwise, and calls the client with a 5 s limit. The handler answers 200 or 503, and the 503 body holds no key or token | In the image with `--network none`: `/health` 200 and `/ready` 503 |
| 6 MCP source search | A script test fails when the generated id list and the `Site` enum differ, when a curated id is not in the enum, and when a count literal appears in `apps/mcp/src` or its README. Jest on `apps/mcp`: no query returns the curated rows; a query finds a source outside them; a broad query returns 50 rows and says it was cut. `tools-remote-sources.spec.ts` still passes | The image builds with the generated file. `tools/list` returns six tools, and a `list_sources` call with a query returns rows |
| 7 `ci.yml` | `scripts/__tests__/ci-workflow.spec.ts` passes with its two registry assertions replaced by: every `uses:` value is a GitHub-owned action pinned to a 40-character SHA, and neither `ever-co/` nor `VERDACCIO` appears in a live line | Verified on 2026-12-04: the first push ran CI at `aec0c75d` and it passed |
| 8 Release workflow | A script test reads `release-image.yml`: the trigger, the permissions, both image names derived from the repository, `linux/amd64`, no `latest`, every action pinned. `check-release.sh` is run against good and bad refs, a branch named like a release, a tag that differs from `package.json`, and a commit with no successful CI run, with a stand-in for the GitHub CLI. The three version literals agree | Both images build locally with the workflow's arguments. Verified on 2026-12-05: release run 47479168537 on the `v0.1.0` tag passed its gate and published both images |
| 9 Upstream workflows removed | `shipped-defaults.spec.ts` and `ci-workflow.spec.ts` pass. A test fails if either removed file comes back | n/a |
| 10 Measurements | n/a | Redis 8 with a password and the API image on an `--internal` network: for each URL form, a set and a get through the image's own Redis client, run inside the API container, succeeds or prints its error; a wrong password is reported without the password in the text. Each image with `--read-only`, and the API with and without each tmpfs: the health route answers. The logger and cache-key answers are read from code and say so |
| 11 Deployment contract | `npm run lint:docs` passes | n/a |
| 12 Owner steps | n/a | CI is green on `origin`. The workflow summary shows two `name:version@digest` lines. Each published image is pulled and its row of §4.4 re-measured |

Each task that changes docs runs `npm run lint:docs`.

## 6. Owner steps

Each push and each tag needs its own yes.

1. **Actions settings, before the first push.** Applied on 2026-12-04 and read back through the GitHub API (Q-142): only selected actions are allowed, and the list is the five the workflows use (`actions/checkout@*`, `actions/setup-node@*`, `docker/setup-buildx-action@*`, `docker/login-action@*`, `docker/build-push-action@*`), with GitHub-owned and verified-creator actions otherwise not allowed; an action must be pinned to a full-length commit SHA; a workflow run from any external contributor's pull request needs approval. A new action in a workflow needs a new entry in that list. Private vulnerability reporting and Dependabot alerts are on; Dependabot security updates are off.
2. **Variables.** Leave the repository variable `EVER_JOBS_LIVE_E2E` unset, so the two live jobs never run.
3. **Dependency updates.** Decided on 2026-12-04 (Q-141): Renovate, through `renovate.json`, moves what the fork pins itself (workflow actions and the Node version in `.node-version`, both Dockerfiles and `ci.yml`), once a week, with a 7-day minimum release age. Renovate also opens a "Dependency Dashboard" issue on the repository. A test fails when the Node version differs between any two of those places, because Renovate may move only some of them in one pull request. npm packages stay with the fork's own lockfile procedure. `.github/dependabot.yml` is deleted, which is how GitHub's documentation says to turn version updates off; an empty `updates` list is rejected with a failing check. The owner installs the Mend Renovate app on this repository; until then nothing opens a pull request.
4. **Rulesets.** Two branch rulesets were added on 2026-12-04 and read back through the GitHub API (Q-142). One targets branches matching `v[0-9]*` with "Restrict creations" and no bypass actor: a manual run takes the workflow and the gate script from the ref it starts on, so the gate cannot protect a branch that was named like a release and carries an edited gate. The pattern is narrower than `v*` so a branch such as `vendor-bump` stays allowed (checked: the rule applies to `v1.2.3` and not to `vendor-bump`). The other targets `main` and `develop` with "Restrict deletions" and "Block force pushes" and no bypass actor. Two tag rulesets on `v[0-9]*` were added on 2026-12-04, after the first push and before the first tag, and read back through the GitHub API: one with "Restrict creations" and the repository admin role as the only bypass actor, so only the owner cuts a release; one with "Restrict updates", "Restrict deletions" and "Block force pushes" and no bypass actor, so not even the owner's credentials can move or delete a release tag. The pattern is the branch ruleset's and the sibling repository's, so one rule covers both repositories; a tag such as `vendor-test` is outside it. A published version then keeps the commit it was cut from, which is what §4.1's Order row assumes (Q-140). A tag made by mistake is removed by disabling that ruleset by hand, on purpose. Whether the rules hold for a real tag is not measured: `v0.1.0` was created by the owner, the role the creation rule lets through, and moving or deleting it was not tried.
5. **Push `develop`**: `git push origin develop`, with no `-u`. The first push publishes the full history. Then confirm which branch GitHub made the default: the weekly schedule and Renovate both act on the default branch, and GitHub names `main` as the default while the repository is empty. Done on 2026-12-04 at `aec0c75d`: GitHub made `develop` the default (read back through the API).
6. **When CI is green, tag**: `git tag v0.1.0` and `git push origin v0.1.0`. Not before Spec 10006's tasks are on `origin`: the owner decided on 2026-12-04 that the first release carries them (Q-144). Tag the commit that was pushed last: CI runs on the last commit of a push, and the gate refuses a commit with no successful run.
7. **Make the two GHCR packages public.** A first publish is private, and the cluster uses no pull secret.
8. **Hand the two pinned references and §4.4** to the cluster repository's session.

## 7. Risks

- **`ci.yml` had never run on GitHub.** The first push was its first run, on 2026-12-04 at `aec0c75d`, and it passed. A failure on a later commit is fixed before the tag.
- **A conflict rule that refuses a well-meant client.** A client that sends both headers gets 400. Nothing sends both today (read from Assay's client and the MCP server).
- **Upstream ports to `ci.yml`.** Every upstream change to a job's steps now needs a hand merge. The deviations row says so.
- **A route in front of the MCP server.** One static token guards a tool that can start a full fan-out. The route is on the internal gateway only, and the API's limits bound each call.
