# Audit findings register, 2026-12-03

This is the evidence the four plans in this folder argue from. It records what a project-wide audit of this fork found on 2026-12-03, what a second round of runs and current sources confirmed, and what the owner decided. Each finding has an ID that the plans cite.

| Field | Value |
| --- | --- |
| Audited commit | `441f629d` on `develop` (4 commits ahead of upstream `6702b0bb`) |
| Method | Six read-only auditors by area, then five follow-up agents: proof runs, a baseline, the unread areas, web research and fork mechanics |
| Status of a finding | `confirmed` (a run showed it), `read` (the cited lines were re-read, nothing was run), `reported` (an auditor's claim, not re-checked), `refuted` |
| Plans | [foundations](./completed/2026-12-03-plan-1-foundations.md), [security and correctness](./completed/2026-12-03-plan-2-security-correctness.md), [dependencies and container](./completed/2026-12-03-plan-3-dependencies-container.md), [docs and rule checks](./completed/2026-12-03-plan-4-docs-rule-checks.md) |

Almost every finding is in code upstream wrote. The fork's own commits touch nothing under `apps/` or `packages/`.

## Owner decisions (2026-12-03)

1. The fork fixes these itself and is content to differ from upstream. No change is proposed upstream.
2. Every fix is recorded as a deviation through the `upstream-review` skill, so a later upstream change in the same place can be judged against it.
3. Dependencies are fixed locally now. Upstream's open pull request 161 (a Dependabot bump of 14 packages) is judged by `upstream-review` when it lands.
4. `EVER_JOBS_CRAWL_CALLER_OVERRIDES` defaults to `stricter` in this fork. This settles `docs/questions.md` Q-126.
5. All four plans are wanted.
6. The fork's spec-number band is 10000 to 19999, in a row with `fork` `jrmatherly` and `repo` `jrmatherly/ever-jobs`. The owner deferred to the recommendation. The name follows the owner's other fork on this machine (`jrmatherly/llm-router`); if the future `origin` is named differently, the one row changes with it. That happened on 2026-12-03: the owner named the fork Trommel, `origin` is `jrmatherly/Trommel`, and the row's `repo` changed to match. Nothing has been pushed. The findings below that say the fork has no `origin` or no remote were true when measured.
7. The three choices under "Landing order and review" below are confirmed.
8. The image defaults in plan 3 are confirmed: auth on, rate limiting on, the docs pages off. The local workspace stack keeps today's behaviour through four lines in `jobs.env`, which the compose file already loads. Nothing is hard-coded in the compose file. The template `jobs.env.example` carries the lines, and the owner copies them.
9. The timeout rule is corrected to match the code (60 s, no connect timeout). The behaviour does not change now. It is revisited once the concurrent-search limit (SEC-9) is in place and measured.
10. The plans are executed subagent-driven: a fresh agent implements each task and a fresh reviewer checks it before the next starts. Plan 2 has 14 tasks in upstream-owned files, where a wrong fix costs a conflict on every later port.

## Landing order and review

The plans land in this order: 1, 2, 3, 4. Plan 1 gates the rest. Plan 3's image defaults need plan 2's auth fix, plan 3's MCP image follows plan 2's MCP guard, and plan 4's offender baselines follow the tests plan 2 adds to seven plugins. Each plan names the tasks that depend across plans.

Three independent reviewers on different models tried to break the plans against the code on 2026-12-03. Every finding that was re-checked and held was applied, and each plan lists them under "Review record". Three choices were made while applying them. The owner confirmed all three on 2026-12-03:

1. Auth turned on with an empty key list has one behaviour, in the app: a 503 on every request that is not a probe, and an error line at boot. The image does not refuse to start. Plan 3 drops the entrypoint script it first proposed.
2. Plan 3 sets or documents every environment variable that plan 2 introduces, because plan 3 owns `.env.example`, the Dockerfiles and the compose files.
3. A missing or wrong API key answers 403 everywhere, as the existing guard does. That includes the gated docs paths. The MCP server is the one exception: a missing bearer token answers 401 with `WWW-Authenticate: Bearer`, which is what bearer authentication calls for.

The band matters only locally. Nothing about it goes upstream. `AGENTS.md` §2 and §4 require a numbered spec before code, and `scripts/docs-lint.ts` fails a spec number that is in no band.

## Baseline

One run each, in a container on Node 26.12.1 with no network, against `441f629d`.

| Check | Result | Wall time |
| --- | --- | --- |
| `npx tsc --project tsconfig.typecheck.json --noEmit`, default heap | out of memory, exit 134 | 73 s |
| the same with `NODE_OPTIONS=--max-old-space-size=4096` | 0 errors, about 2.5 GB used | 42 s |
| `npm run lint:docs` | pass | 3 s |
| `npm run test:scripts` | 22 suites, 339 tests pass | 9 s |
| `npm run test:core` | 175 suites pass, 1 skipped; 6,390 tests pass, 4 skipped | 231 s |
| Jest on six of the eight feature plugins (the two database stores were not run) | 17 suites; 495 pass, 5 skipped | 13 s |
| Jest on `apps/mcp` | 7 suites, 135 tests pass | 4 s |

## Foundations

| ID | Finding | Status | Evidence |
| --- | --- | --- | --- |
| FND-1 | The fork has no spec-number band, so no spec can be numbered and the spec-before-code rule blocks every code change. Upstream holds 1 to 4999 (highest used 1761); another fork holds 5001 to 5999 (highest 5175). A new row needs `fork`, `repo`, `start`, `end`. With no `origin`, `SPEC_FORK_REPO=<owner>/<repo>` selects the row. Upstream's own row still names `ever-jobs/ever-jobs`, so a lookup for `ever-co/ever-jobs` matches nothing. | confirmed | `.specify/ranges.json`, `scripts/next-spec-number.ts`, `scripts/docs-lint.ts` checks 6 and 7 |
| FND-2 | The repo has no `node_modules` and pins no Node version. The machine's default Node is 24; the Dockerfile uses 26.12.1. `mise exec node@26 -- npm ci` works from the public registry: 1,076 packages in 19 s, 696 MB. The image sets `NODE_ENV=production`, so `npm ci` inside it leaves out dev dependencies. | confirmed | a run on a copy of the tree; 1,090 of 1,095 lockfile entries resolve from `registry.npmjs.org`, the other 5 are workspaces |
| FND-3 | The type check CI runs dies where Node's default heap is about 2 GB (2144 MB in the 9 GB container of the baseline). On an 18 GB host the default is 4192 MB and it passes (plan 1 Task 4). No workflow sets `NODE_OPTIONS`. | confirmed | Baseline table; `.github/workflows/ci.yml:104,109` |
| FND-4 | The pinned Node 26.12.1 misses the 26.13.1 security release of 2026-11-10. The latest 26.x is 26.14.0 (2026-11-30). Node 26 has been Active LTS since 2026-10-28. | confirmed | `Dockerfile:2,57`, `.deploy/mcp/Dockerfile:5,17`; nodejs.org release index |
| FND-5 | `docs/upstream-review/reviews/` is empty. No review has been logged, and there is no stated convention for recording a fork-only fix beyond a row in `deviations.md`. | confirmed | `ls docs/upstream-review/reviews` |

## Security and correctness

| ID | Sev | Finding | Status | Evidence |
| --- | --- | --- | --- | --- |
| SEC-1 | high | Dedup drops every job with no company name or no title, and dedup is on by default. Three jobs in, one out: `raw_count: 3`, `count: 1`, `mergedPairs: 0`, and `per_source` still says 3. Nothing in the response names the lost jobs. | confirmed | `apps/api/src/jobs/jobs.aggregator.ts:605`; `packages/plugins/dedup-hybrid/src/dedup-hybrid.service.ts:79,150`; proof `f1-dedup-drop.spec.ts` |
| SEC-2 | high | With `ENABLE_API_KEY_AUTH=true` and an empty `API_KEYS`, the guard admits every request. The boot log prints "API key auth: ENABLED" with no warning. | confirmed | `apps/api/src/auth/api-key.guard.ts:120`; `apps/api/src/main.ts:102`; proof `f2-auth-fail-open.spec.ts` |
| SEC-3 | high | The MCP server's HTTP mode has no authentication, binds every interface and checks neither `Host` nor `Origin`. An unauthenticated `tools/list` returns all six tools, and the server attaches `EVER_JOBS_API_KEY` to every call it makes. The MCP specification of 2026-07-28 says a server MUST validate `Origin` and answer 403 when it is invalid. | confirmed | `apps/mcp/src/index.ts:447-482`; `apps/mcp/src/tools.ts:79-83`; `.deploy/mcp/Dockerfile` defaults to HTTP mode |
| SEC-4 | medium | `caCert` never loads a certificate. It builds an agent with `rejectUnauthorized: false`, and a missing file raises no error. The CLI flag `--ca-cert` is described as a path to a CA certificate. The REST path already strips a caller's `caCert` (upstream pull request 167), so the CLI and library paths remain. | confirmed | `packages/common/src/http/http-client.ts:1141`; `apps/cli/src/commands/search.command.ts:530`; proof `f7-cacert.spec.ts` |
| SEC-5 | medium | An unhandled error's `message` is returned to the caller in `detail`. The error log prints `Date.now()` as a duration, and prints `no-id` unless the caller sent an `x-request-id` header. A body over body-parser's limit comes back as a 500 carrying the parser's message, not a 413. The same message reaches the caller in the NDJSON error line and in GraphQL errors, which the filter rethrows (`http-exception.filter.ts:31-35`). | confirmed | `apps/api/src/filters/http-exception.filter.ts:82-91`; `apps/api/src/jobs/jobs.controller.ts:1011-1013`; proof `f5-error-body-leak.spec.ts` |
| SEC-6 | medium | A negative or fractional `offset` and a negative `resultsWanted` pass validation and reach a plugin. LinkedIn sends `start=-100` and `start=1.5`. About 96 plugin files use `slice(0, resultsWanted)`. Not a problem, each bounded before a plugin: `retries` (clamped to 10), `retryBackoff` (ignored with a warning), a 5,000-entry `siteType` (de-duplicated), `linkedinCompanyIds` (URL-encoded). | confirmed | `packages/models/src/dtos/scraper-input.dto.ts:113-292`; proof `f6-dto-bounds.spec.ts` |
| SEC-7 | medium | One GraphQL operation with 50 aliased `searchJobs` fields runs 50 searches. Nothing limits aliases, depth or cost. The throttler counts each aliased field, but rate limiting is off by default. `@escape.tech/graphql-armor` 3.2.1 supports Apollo Server 5. | confirmed | `apps/api/src/app.module.ts:79-90`; proof `f4-graphql-fanout.spec.ts` |
| SEC-8 | high | Outbound responses have no size cap. `axios.create` sets no `maxContentLength`; only the robots.txt and sitemap fetches do. A caller can choose a fetched URL through `companyUrl`. | read | `packages/common/src/http/http-client.ts:1147-1155`, the only `maxContentLength` is at line 2126 |
| SEC-9 | high | Nothing limits how many searches run at once. Each runs 64 sources at a time for up to 120 s and may hold 40,000 jobs. A search with no `siteType` covers every source that is not an ATS, about 1,775. | read | `apps/api/src/jobs/jobs.service.ts:164,735-739`; `apps/api/src/config/search-config.ts:11,68` |
| SEC-10 | high | By default any caller can set `minIntervalMs: 0`, `maxConcurrentPerHost: 0`, `respectRetryAfter: false` and its own proxies for every source that is not locked. Decided: default to `stricter`. | read | `packages/common/src/http/crawl/resolve.ts:530-543`; `packages/common/src/http/crawl/env.ts`; `docs/questions.md` Q-126 |
| SEC-11 | low | With auth on, GraphQL introspection, the Apollo sandbox, Swagger and Scalar answer without a key. | confirmed | `apps/api/src/app.module.ts:89`; `apps/api/src/main.ts:64-88`; a GET against the local instance |
| SEC-12 | low | The default CORS setting sends `Access-Control-Allow-Origin: *` with `Allow-Credentials: true`, which browsers reject. | confirmed | `apps/api/src/main.ts:39-42` |
| SEC-13 | low | The standard key check uses `Array.includes`; a constant-time `keyListIncludes` already exists and is used only for raw capture. Node's `timingSafeEqual` throws on unequal lengths, so a caller of it must deny on a throw. | read | `apps/api/src/auth/api-key.guard.ts:66,152`; `apps/api/src/auth/include-raw-access.ts:84` |
| SEC-14 | medium | The egress guard passes two-label in-cluster names such as `kubernetes.default`; a proxied request is never DNS-checked for its target. Two smaller gaps: a redirect from an `egressAllowHosts` host to a private address is followed (no production code sets that option), and three TEST-NET ranges and Teredo are not treated as private. | confirmed | `packages/common/src/http/crawl/egress-guard.ts:55-67,104-134,246-256`; `packages/common/src/http/http-client.ts:2047-2049` |
| SEC-15 | low | The CLI's `--verbose` prints the whole `--stdin` JSON, including source credentials. | reported | `apps/cli/src/commands/search.command.ts:163` |
| SEC-16 | low | Salary statistics mix pay periods when a compensation has no interval, and `Math.min(...lows)` throws on about 150,000 elements. | confirmed | `packages/analytics/src/analytics.service.ts:99,119-134` |
| SEC-17 | low | The legitimacy input hard-codes `sourceCount: 1`, so "seen on three or more sources" can never apply, and an expired posting is reported as an off-platform redirect. | reported | `apps/api/src/jobs/jobs.controller.ts:1180-1186` |
| SEC-18 | low | CareerJet builds every job with `id: null`. ever-hust rejects a job with no id. | read | `packages/plugins/source-careerjet/src/careerjet.service.ts:172` |
| SEC-19 | low | Six plugins report a failed request as an empty board: CareerBuilder, Monster and SimplyHired never call `classifyScrapeError`; Dice's HTML path, eploy and skeeled drop the reason. | reported | `packages/plugins/source-careerbuilder/src/careerbuilder.service.ts:83`; `source-ats-eploy/src/eploy.service.ts:138`; `source-ats-skeeled/src/skeeled.service.ts:154` |
| — | — | Refuted: the in-memory cache does not leak one request's enrichment into another. The store returns a copy. | refuted | proof `f3-cache-aliasing.spec.ts` passes today |

Note, 2026-12-03, after plan 2: the rows above describe the code at `441f629d`. Spec 10002 fixed SEC-1 to SEC-19 except five parts it left out on purpose: the real `sourceCount` of SEC-17, a redirect from an `egressAllowHosts` host to a private address (SEC-14), a DNS check of a proxied request's target (SEC-14), GraphQL depth, cost and alias limits beyond the cap on `searchJobs` fields (SEC-7), and a size cap on pages fetched through the browser pool, which is outside `HttpClient` (SEC-8). What the fixes turned up is under "Found while fixing" below.

## Dependencies and container

| ID | Sev | Finding | Status | Evidence |
| --- | --- | --- | --- | --- |
| DEP-1 | high | `npm audit` on the lockfile reports 67 advisories: 3 critical, 27 high, 37 moderate. Fixed inside the declared ranges: axios 1.18.1 to 1.22.0 (two of its advisories bypass a custom DNS lookup or `maxRedirects`), follow-redirects to 1.16.2, proxy-addr to 2.0.8 (express itself stays at 5.2.1, which `@nestjs/platform-express` requires exactly), undici to 7.30.1, `@modelcontextprotocol/sdk` 1.29.0 to 1.32.2, cross-spawn to 7.1.0. | confirmed | `npm audit --package-lock-only` on 2026-12-03 |
| DEP-2 | high | The repo's own `overrides` pin three vulnerable versions: `multer` 2.2.0 (fixed in 2.5.0), `ws` 8.21.0 under `openai` and `@nestjs/graphql` (fixed in 8.23.0), and `body-parser` 1.20.5 under `express` and `@nestjs/platform-express` (fixed in 1.20.9 and 2.4.0). An in-range update cannot fix these. Three more pins also hold flagged versions: `qs` 6.15.2, `undici` 6.27.0 under `testcontainers` (dev-only) and `js-yaml` `^4.3.0`. A lockfile-only trial gave 67 advisories, then 39 after the in-range update, then 28 after the pins (0 critical, 5 high); treat those as leads until the real update is run. | confirmed | `package.json` `overrides` |
| DEP-3 | medium | Two groups need a major upgrade and are not planned here: the `@graphql-tools` chain needs `@nestjs/graphql` 14, which needs NestJS 12; `zod` needs 4. `nx` 19 (dev-only) needs 24. | confirmed | advisory ranges; NestJS 12 migration guide |
| DEP-4 | medium | The runtime image runs as root and carries dev dependencies. `node_modules` is 762 MB and the image is 1.29 GB. | confirmed | `Dockerfile:66`, no `USER` line; `id` in the image prints `uid=0` |
| DEP-5 | medium | The image, `.env.example` and `docker-compose.yml` default to auth off, rate limit off, CORS `*` and Swagger on. | confirmed | `Dockerfile:81-109`; `.env.example:7-8,29,282,288`; `docker-compose.yml:20,37,47` (line 25 already turns rate limiting on) |
| DEP-6 | medium | The MCP image installs with `npm install` and no lockfile, so its versions float and the root `overrides` do not apply. | read | `.deploy/mcp/Dockerfile:10-11` |
| DEP-7 | low | `.dockerignore` does not exclude `.codegraph`, `.serena`, `.remember`, `.specify` or `.claude`, about 700 MB of build context. | confirmed | `du -sh` |
| DEP-8 | low | `ci.yml` has no `permissions:` block, pins first-party actions by tag, and runs a live third-party test weekly. The fork has no remote, so nothing runs yet. | read | `.github/workflows/ci.yml:12-13,341-346` |
| DEP-9 | low | Local entry points are broken: `docker-compose.dev.yml:33` runs `ts-node-dev`, which is not installed; the Makefile's `clean-start` calls a `start` script that does not exist; `make lint` runs eslint with no config. | reported | the files named |
| DEP-10 | low | Six install scripts are outside npm's `allowScripts` and a newer npm may refuse them. A peer conflict is overridden: the GraphQL playground plugin wants `@apollo/server` 4 and gets 5. | reported | `npm ci` warnings |

Note, 2026-12-04, after plan 3: the rows above describe the code at `441f629d`. Spec 10003 is done. It fixed FND-4, DEP-1, DEP-2 and DEP-4 to DEP-9. `npm audit` went from 67 entries to 32 (9 high, 23 moderate, 0 critical), and the 32 are accepted in `docs/log.md` until the major upgrades of DEP-3. DEP-3 and DEP-10 are non-goals, and the pinning of actions to a commit SHA and the weekly live test (the rest of DEP-8) wait for the first push to `origin`. What the fixes turned up is under "Found while fixing" below.

## Docs and rule checks

| ID | Finding | Status | Evidence |
| --- | --- | --- | --- |
| DOC-1 | `CONTRIBUTING.md` and the README's contributing section describe a procedure that fails the repo's checks: `packages/source-<name>/` (0 such directories), a `scraperMap` that does not exist, no `@SourcePlugin`, camelCase file names, a "rate-delay". | confirmed | `CONTRIBUTING.md:10,26,43-56,75,92,118,126`; `README.md:1450` |
| DOC-2 | Docs say "160+" sources and `tool_manifest.json` says "65+". The `Site` enum has 1,961. | confirmed | `README.md:14,204,328`; `docs/ARCHITECTURE_OVERVIEW.md:36`; `docs/PLUGIN_ARCHITECTURE.md:38` |
| DOC-3 | `tool_manifest.json` lists 65 sites and one endpoint, points at `/api/docs` (404; the docs are at `/docs` and `/swg`), and lacks 17 input fields and the pagination and dedup output fields. | confirmed | the file; the live OpenAPI document |
| DOC-4 | Lines the fork moved into its rule files repeat false upstream claims: models are "Zod-validated" and `export-*` plugins exist (`docs/REPO_LAYOUT.md:38,42`); `ai-classifier` and `store-postgres` exist (`.claude/rules/plugins.md`); `getCacheTTL()` exists, the cache TTL is 5 minutes (the code defaults to 3,600 s at `apps/api/src/cache/cache.service.ts:30`) and timeouts are 3 s connect and 12 s total (`.claude/rules/performance.md`; the code uses 60 s and no connect timeout). | confirmed | grep; `packages/common/src/http/http-client.ts:1122` |
| DOC-5 | Smaller errors: `AGENTS.md` §7 names a `health/` directory that is a file; `AGENTS.md` §2 and §4 name `docs/specs/`, which does not exist; the README names `npm run start:prod`, typechecks with `tsconfig.base.json` and asks for Node 18. | confirmed | the files named |
| RULE-1 | 46 plugins call `randomSleep` 58 times (65 plugins once imports and `setTimeout(resolve` pauses are counted), 8 pause in a private `delay()`, and 4 retry by hand (ashby, adp, tesla, google), all on top of the crawl limiter. | confirmed (count of 46) | `rg 'randomSleep\('` over `packages/plugins/source-*/src` |
| RULE-2 | 246 source plugins have no `__tests__/*.service.spec.ts`, and 69 specs never assert a diagnostic reason. | confirmed (re-measured for plan 4) | scripted sweep |
| RULE-3 | 258 plugins hard-code a browser User-Agent without the opt-in. The client replaces it, so it is dead configuration. | reported | `rg 'Mozilla/5\.0'` |
| RULE-4 | No test fails on a duplicate `companyDomains` host. There is none today among 132 hosts. | confirmed | sweep |
| RULE-5 | `source-exa` and `source-upwork` have no `tsconfig.json`. | reported | layout sweep |
| RULE-6 | There is no linter. A minimal config found 60 unused variables in 46 files of a 1,300-file sample in 6 s. | reported | one run |

Note, 2026-12-04, after plan 4: the rows above describe the code at `441f629d`. Spec 10004 is done. It fixed DOC-1 to DOC-5, RULE-1, RULE-2, RULE-4 and RULE-5. Tests in `scripts/__tests__/plugin-registration.spec.ts` and `scripts/__tests__/tool-manifest.spec.ts` now hold the plugin layout, `companyDomains` hosts, pacing, service specs, diagnostic assertions, the documented source count and the manifest. Pacing, service specs and diagnostic assertions are held against a baseline that only shrinks (`scripts/__tests__/fixtures/plugin-rules-baseline.json`: 66, 240 and 68 plugins). RULE-1 still leaves hand-written retry loops undetected. RULE-3 and RULE-6 stay deferred. What the fixes turned up is under "Found while fixing".

## Handed to ever-hust

Both sit in client code nothing calls yet, and both were read in each repo. The fix belongs in an ever-hust session, with rows in that repo's own deviations table. One open decision there bears on both: ever-hust's Undecided list asks whether it syncs from upstream's hosted API or from this fork. If it syncs from upstream's, the client must match that API, not this one.

| ID | Finding | Evidence |
| --- | --- | --- |
| HUST-1 | The client's site enum has `ziprecruiter`; this API's value is `zip_recruiter`. Fixed in Assay at `a94c8d0` on 2026-12-03: the client sends `zip_recruiter`. | `ever-hust/packages/jobs-api/src/types.ts:7`; `packages/models/src/enums/site.enum.ts:4` |
| HUST-2 | The client sends `jobType` as an array; this API takes one value. Fixed in Assay at `a94c8d0` on 2026-12-03: the request carries one value. | `ever-hust/packages/jobs-api/src/types.ts:70`; `packages/models/src/dtos/scraper-input.dto.ts:123-126` |

## Deferred, with the reason

| Item | Why it is not planned now |
| --- | --- |
| NestJS 12 with `@nestjs/graphql` 14, and zod 4 (DEP-3) | Major upgrades. NestJS 12 is ESM-only and changes hook order and the `ValidationPipe` error format. Each needs its own spec. |
| 807 company plugins that each carry a copy of the Greenhouse client | A rewrite makes every later upstream port of those plugins conflict. Decide after the first upstream reviews show how often they change. |
| Browser plugins reach private addresses after the first URL; three plugins skip the check | `page.route` cannot see redirect hops. The sources point to a filtering forward proxy, which is new infrastructure. Read from code, not run. |
| `merge-default` is bound and never called | Either call it from dedup or stop binding it. That is a product choice about which source wins a field. |
| OpenAPI has no response schemas; the CLI and the MCP server wire 158 of 1,961 sources | Features, not defects. |
| One wildcard to replace 1,975 per-plugin lines in `tsconfig.base.json` and `jest.config.js` | Upstream changed those files 47 and 48 times in 90 days. Untested. |
| 85 questions in `docs/questions.md` answered by default | Owner review. Q-126 is settled above. The four that most affect users are Q-094, Q-125, Q-093 and Q-099. |
| 767 `tasks.md` files with unchecked boxes for shipped code | Upstream's records. No user is harmed. |
| Upstream pull request 127, "import JobsService dependencies so the CLI boots" | Checked in plan 3. Its `apps/cli/src/cli.module.ts` is what `b2ea7068` carries, byte for byte, and the pull request is still open upstream (2026-12-04). |

## Found while fixing, 2026-12-03

Found while plans 2 to 5 were implemented and reviewed. None is fixed unless its status says so. The rows marked "Plan 3", "Plan 4" or "Plan 5" are open, except where the status says otherwise.

| Finding | Status | Evidence |
| --- | --- | --- |
| `express` 4.22.2 under `apps/mcp/node_modules` cannot load on the host because the lockfile has no `array-flatten` for it, so MCP HTTP mode cannot start. Plan 3 Task 2: a lockfile-only trial of the in-range update added `array-flatten` 1.1.1. | confirmed | `cd apps/mcp && node -e 'require("express")'` gives `Cannot find module 'array-flatten'` |
| Refuted: `parseInt(process.env.PORT, 3001)` does not pass 3001 as a radix. `parseInt` there is a local `(val, fallback)` helper, and `PORT` chooses the port. | refuted | `apps/api/src/config/configuration.ts:43-47`; a run of the config factory on 2026-12-03 gave 3001 unset, 4000 for `4000`, 3001 for `abc` |
| `npm run cli` fails before any command runs with `Cannot find module apps/cli/src/cli.module`, because the script gives `ts-node` no `--project` and the repo has no root `tsconfig.json`. Plan 3 Task 11. | confirmed, fixed in `b2ea7068` | `package.json` script `cli`. Corrected 2026-12-04: with `--project tsconfig.base.json` alone, `--help` still exited 1. It was never true that the flag was enough. Three causes were stacked: the script line; `CliModule` provided `JobsService` without importing `AppConfigModule`, `MetricsModule` and `PluginModule` (upstream pull request 127's change); and `apps/cli/src/main.ts` turned commander's help exit into exit 1 |
| With `?diagnostics=`, each source's `detail` is the raw thrown message cut to 300 characters, not scrubbed, and `exclusion_error.message` is the raw text of the exception the exclusion filter threw. | read | `packages/models/src/dtos/scrape-diagnostics.dto.ts:230`; `apps/api/src/jobs/jobs.aggregator.ts:698-702`; `apps/api/src/jobs/jobs.controller.ts:662-663` |
| `null` for `offset` or `resultsWanted` passes validation and reaches plugins as `null`, `offset` has no ceiling, and `distance`, `hoursOld`, `requestTimeout`, `rateDelayMin`, `rateDelayMax`, `maxConcurrentCompanies`, `retryDelay` and `retryMaxDelay` are `@IsNumber()` with no bounds. | read | `packages/models/src/dtos/scraper-input.dto.ts` |
| A proxied request from a `caCert` client verifies against the bundled roots only, because `createAgent` builds the proxy agents with no `ca`. | read | `packages/common/src/http/http-client.ts:1238-1248` |
| A public name that resolves to a private address (`127.0.0.1.nip.io`) passes the egress name check; a direct request has the DNS guard, a proxied request does not. | read | `packages/common/src/http/crawl/egress-guard.ts` |
| `searchJobs` is a non-null GraphQL field, so when the search gate refuses one field of a batched operation the whole `data` is null and the searches that ran are discarded. | read | `apps/api/src/jobs/jobs.resolver.ts` |
| Under the `stricter` default every source takes the locked paths, so pacing, redirect handling and proxy pinning change for a request that sends no `crawl` and no `proxies` (ever-hust's sync). The response shape is unchanged. Read from code, not measured on traffic. | read | `docs/CRAWL_POLICY.md` §2, §9, §10 |
| After a client disconnects from an NDJSON search, its slot in the search gate is held until the deadline (120 s by default). | read | `apps/api/src/jobs/search-gate.ts` |
| Every 413 logs "Unhandled exception" with a stack at error level. | read | `apps/api/src/filters/http-exception.filter.ts` |
| A plugin that emitted both `id: null` and an empty `jobUrl` would give all its rejected jobs one `unclustered:` id. None was found; not every plugin was checked. | read | `apps/api/src/jobs/jobs.aggregator.ts` |
| `EVER_JOBS_ALLOW_CALLER_INSECURE_TLS=true` now lets a REST caller name a server-side file to be read and trusted as a CA. | read | `apps/api/src/jobs/search-input.ts` |
| `apps/api/src/auth/gql-throttler.guard.ts` compared keys with `Array.includes`. Fixed in plan 2 with SEC-13: it now uses `keyListIncludes`. | read | `apps/api/src/auth/gql-throttler.guard.ts:47` |
| Plan 3: with auth off, a search that names no site fans out to every non-ATS source, through the REST search, `/api/jobs/analyze` and GraphQL. No setting narrows it: `DEFAULT_SITE_NAMES`, the other `defaults.*` config keys and `LOG_LEVEL` are read by nothing. | open, measured | Seen during the Task 6 investigation: the API image with no network logged "Running 1771 scrapers (concurrency 64, deadline 120000ms, list mode)" for `{}`; `apps/api/src/config/configuration.ts` (`defaults`, `logLevel`) has no reader |
| Plan 3: a JSON search runs to its deadline after the client disconnects. Only the NDJSON stream stops on close. | open, measured | Seen during the Task 6 investigation: client gone at 20 s, server ran 120 s |
| Plan 3: a CLI command that throws goes to nest-commander's default error handler, which sets no exit code, so a failed command may exit 0. | open, read | Seen in the Task 11 review; `apps/cli/src/main.ts` |
| Plan 3: the dev compose service runs as root (the builder stage and `docker-compose.dev.yml` set no user), inherits the base file's `curl` health check although the builder image has no `curl`, and a dev `up --build` tags the builder image as `ever-jobs-api:latest`. | open, read | Seen in the Task 10 review; `Dockerfile` (`apk add` of `curl` only in `runtime`), `docker-compose.yml` `image:` and `healthcheck` |
| Plan 3: `docker-compose.yml` has no data volume, so a SQLite file under `/app/data` does not survive a recreated container, and it still defaults Swagger on at `api/docs` while the image defaults it off. | open, read | Seen in the SQLite hint review and the Task 10 review; `docker-compose.yml` |
| Plan 3: the upstream Kubernetes manifest turns auth and the rate limit off. Left unedited by owner decision; `docs/DEPLOYMENT.md` warns. | open, read | `.deploy/k8s/k8s-manifest.prod.yaml` (`ENABLE_API_KEY_AUTH`, `RATE_LIMIT_ENABLED`) |
| Plan 3: `@types/node` and `undici-types` (about 3 MB) stay in the MCP image, because the root project's production tree reaches `@types/node` through `nest-commander`'s peer `@types/inquirer`. | open, measured | Seen in fix wave A; `.deploy/mcp/Dockerfile` |
| Plan 3: `--omit=optional` in the MCP image's prune would also drop an optional runtime dependency that `apps/mcp` adds later. | open, read | Seen in the fix wave A review; `.deploy/mcp/Dockerfile` |
| Plan 3: two specs each failed once in a full Jest run under load and passed alone and in the quiet full run at `804bbc8f`: `apps/api/__tests__/integration/graphql-disabled.integration.spec.ts` and `packages/plugins/dedup-hybrid/__tests__/dedup-perf.spec.ts`. Cause not found. | open, measured | Seen in Tasks 2 and 3 |
| Plan 3: the release spec, a later spec in the 10000 band, is to cover image names, a release workflow, accepting the API key as an `Authorization: Bearer` header, a metrics-only key, and Redis sizing for the cluster cache, as the owner decided on 2026-12-04. | open | Owner decision |
| Plan 4: `source-ats-adp` sleeps through the shared `sleep` helper of `@ever-jobs/common`, which the first pacing pattern missed. The widened pattern catches it, and the plugin joined the pacing baseline. Investigated 2026-12-04: the loop is upstream's Spec 5163 throttle recovery (`adp.service.ts:273-327`, file identical to upstream's): details four at a time on a client with `retries: 0`, then a 30 s wait and a serial retry of the rejected ones, 300 ms apart, for two rounds. It never re-requests a 429 early, so it does no harm. It stays in the baseline and is not added to `PACING_ALLOWED`: it is a retry loop outside `HttpClient`, it ignores `Retry-After`, and it waits 30 s after any rejection, not only a 429. The fix is to declare `crawl: { throttleRetryDelayMs: 30000 }` in the plugin's `@SourcePlugin` manifest and delete the loop and the second client; `throttleRetryDelayMs` is the client's back-off floor after a 429 and cools the whole host for as long, retried or not. Not done: no plugin declares `crawl` today, the limiter (about 200 requests per rolling window, upstream's figure) only shows against ADP itself, which no agent may request, and the change would be a standing deviation in an upstream file. | baselined, measured; fix known, not applied | Seen in the final review; `packages/plugins/source-ats-adp/src/adp.service.ts`, `scripts/__tests__/fixtures/plugin-rules-baseline.json`; `.specify/specs/5163-adp-detail-throttle-recovery/spec.md`, `packages/common/src/http/crawl/types.ts` (`throttleRetryDelayMs`) |
| Plan 4: README section headings still carry per-category counts (`Search-Based Job Boards (109)` and others) that no test checks. | open, read | Seen in the Task 7 review; `README.md` |
| Plan 4: `docs/CLI.md` still says `yarn install`; the repo uses npm. | open, read | Seen in the final review; `docs/CLI.md:11` |
| Plan 4: the Retry bullet of `.claude/rules/performance.md` still opens with "max 3 retries; circuit-break after 5 consecutive failures", which nobody has checked against the code. | open, not checked | Seen in the final review; `.claude/rules/performance.md` |
| Plan 5: a `REDIS_URL` that does not parse stops the boot, and the boot log prints the whole URL, password included. `new KeyvRedis(redisUrl)` runs in the module factory and Node's `ERR_INVALID_URL` error carries its input. A password with an unencoded `/`, `#` or `?` is enough (each run alone on the host with the image's client versions; `@` and `:` alone parse, and a bare `%` throws `URIError` without the URL). The image run tested the six characters together. The contract tells a deployment to percent-encode the password. | open, measured | Seen in the Task 10 review; `apps/api/src/cache/cache.module.ts:40`; `docs/log.md`, "Four measurements for the deployment" |
| Plan 5: a `REDIS_URL` that parses and is wrong does not stop the boot or change `/health` or `/ready`. With a wrong password or a host that does not resolve a cache read was still pending after 30 s, and `CacheService.get` awaits it with no time limit, before the fan-out and before the concurrent-search limit, so a REST or GraphQL search is expected never to finish (the search itself was not run). An NDJSON search keeps sending a `progress` line with zero sources every 10 s, so an idle timeout on the caller does not end it. `/api/jobs/analyze` does not use the cache. With no password a write reports success and stores nothing. | open, measured; the effect on a search read from code | Seen in Task 10 and the Task 11 review; `apps/api/src/cache/cache.service.ts:55-72`, `apps/api/src/jobs/jobs.controller.ts:765,893-899` |
| Plan 5: the MCP server has no rate limit and no per-caller identity. One static token guards a tool that can start a search across every source; the API's concurrent-search limit and rate limit are what bound it. | open, read | Spec 10005 §3; `apps/mcp/src/http-guard.ts` |
| Plan 5: the MCP SDK in the lockfile speaks protocol revision 2025-11-25; the current specification is 2026-07-28. | open, read | Spec 10005 §3 |
| Plan 5: the metrics scraper authenticates with a full-access API key, and `/metrics` is served on the API's own port, 3001. A metrics-only key and a separate port are a follow-up spec. | open, by owner decision | Spec 10005 §3 |
| Plan 5: `setupSteps` in `scripts/__tests__/ci-workflow.spec.ts` compares empty strings, because no job has `run: npm ci` on one line, so its "same setup steps" assertions hold nothing. It is upstream's test. | fixed, Spec 10006 Task 6 | Seen in the plan 5 review; `scripts/__tests__/ci-workflow.spec.ts:54-60` |
| Plan 5: a release bumps the version by hand in three places (`package.json`, `apps/api/src/openapi.ts`, `apps/mcp/src/index.ts`). A test holds the three together; no script bumps them. | open, by design; Spec 10006 Task 6 adds `apps/mcp/package.json`, the lockfile entries and the `/health` fallback to the test | Spec 10005 §3; `scripts/__tests__/release-workflow.spec.ts` |
| Plan 5: the header comment of `.deploy/k8s/k8s-manifest.prod.yaml` still names `docker-build-publish.yml`, which the fork removed. The file is upstream's and is left as it is. | open, read | Seen in Task 9; `.deploy/k8s/k8s-manifest.prod.yaml:5` |
| Plan 5: `robots-parser` 3.1.2 is inside the declared range (`^3.0.1`) and does not compile with `packages/common/src/http/crawl/robots.ts` (TS2497 and TS2694: its type declarations changed). The lockfile holds 3.0.1, so `npm ci` is safe, but a plain `npm update` or a regenerated lockfile takes 3.1.2 and breaks the type check. | open, measured | Seen in the npm update of 2026-12-04; `packages/common/src/http/crawl/robots.ts:2,11` |
| Plan 5: the rate-limit tracker counts a keyless IPv6 client by its full address. `@nestjs/throttler` 6.7.0 groups IPv6 clients by /64 in its default tracker, but `GqlThrottlerGuard.getTracker` overrides it, so a client that rotates addresses inside its /64 gets a fresh bucket each time. | fixed, Spec 10006 Task 6 | Seen in the review of the npm update; `apps/api/src/auth/gql-throttler.guard.ts:46-55` |
| Plan 5: every search logs its sites, search term and locations, and the access log prints the query string. None is a credential, and `auth` and `proxies` are never logged. | open, read | Seen in the Task 10 review; `apps/api/src/jobs/jobs.controller.ts`, `apps/api/src/interceptors/logging.interceptor.ts` |
| Spec 10006: seven plugin source files still hold upstream's default User-Agent, `Mozilla/5.0 (compatible; EverJobs/1.0; +https://github.com/ever-jobs/ever-jobs)`: `source-ats-inhire`, `source-bdjobs`, `source-internshala`, `source-jobsbylevel`, `source-simplifyjobs`, `source-solidjobs` and `source-wellfound`. They reach the wire only under the `legacy` preset or `plugin` mode, which the deployment does not use, and the files are upstream's. Beside them, seven more plugins set a bare `User-Agent: EverJobs/1.0` header (canadajobbank, francetravail, freelancercom, getonboard, jobtechdev, joinrise, navjobs), which the configured User-Agent replaces under `identify`; Careerjet sends `user_agent=EverJobs/1.0 (+https://github.com/ever-co/ever-jobs)` as an API query parameter, not a header, so a Careerjet search does name upstream; and SimplyJobs always fetches its feed host's robots.txt (`raw.githubusercontent.com`) and matches the token `everjobs` with its own parser, whatever `EVER_JOBS_CRAWL_ROBOTS_TXT` says. | open, by design | Spec 10006 §4.3; `git grep -l 'compatible; EverJobs/1.0' -- packages/plugins/*/src` |

## Not covered by the audit

- No request was sent to a real job site, so no search ran end to end against live sources.
  - Note, 2026-12-04: on 2026-12-03, during plan 3, one search reached real job sites. See the Spec 10003 entry of 2026-12-04 in `docs/log.md`.
- No `*.e2e-spec.ts` was run.
- SEC-8, SEC-9 and SEC-10 were read from code and not driven with load.
- Proxy credentials were not traced through every error path.
