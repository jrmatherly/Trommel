# Spec 10006 — First-deploy fixes

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10006 |
| Status       | done |
| Area         | Search cache and Redis, boot check, crawler identity and its operator page, MCP guide text, script tests, audit register |
| Last updated | 2026-12-05 |

## 1. Problem

Spec 10005 makes the fork releasable. Research on 2026-12-04, after the first push, found defects that a first deployment would meet. Each was checked against the code, and the Redis ones were measured against Redis 8 on an internal Docker network with the client versions the lockfile holds (`keyv` 5.6.0, `@keyv/redis` 5.1.6, `@redis/client` 5.12.1, `cache-manager` 7.2.9). The measurements are in `docs/log.md`, "Research after the first push".

- **A Redis that is wrong or down hangs every search.** `CacheService.get` and `set` await the store with no time limit (`apps/api/src/cache/cache.service.ts:60,80`). The search awaits the read before the fan-out and the write after it (`jobs.controller.ts:765,819`, `jobs.resolver.ts:130,188`). Measured: one read was still pending after 8 s with a wrong password, with a host that does not resolve and with a server that accepts the connection and never answers, and after 10 s when Redis stops after a healthy start. The last case is new: the register knew only the wrong URL. That a whole search request then never finishes is read from code; no search was run.
- **A failed cache write looks like a success.** In every failing case `set` resolved without an error, nothing was stored and nothing was logged. Nothing listens for the store's `error` event (`cache.module.ts:40`).
- **A `REDIS_URL` that does not parse prints the password.** `new KeyvRedis(redisUrl)` runs in the module factory with no check before it (`cache.module.ts:31-40`), and `assertEnv` never reads `REDIS_URL`. Measured: an unencoded `/`, `#` or `?` in the password, or a bad port, stops the boot with Node's `Invalid URL` error, whose `input` property holds the whole URL, and Nest prints it.
- **The crawler tells every site that it is someone else.** The default User-Agent is `Mozilla/5.0 (compatible; EverJobs/1.0; +https://github.com/ever-jobs/ever-jobs)` (`packages/common/src/http/crawl/defaults.ts:4-18`). A site operator who wants to reach whoever is crawling them is sent to a URL the fork does not own (it redirects to `ever-co/ever-jobs`, measured), and the fork's own README repeats upstream's "For website operators" section, which sends complaints to upstream.
- **The MCP server's guide names two source ids that do not exist.** `apps/mcp/src/index.ts:432` lists `ziprecruiter` (the id is `zip_recruiter`) and `sercanto` (no `Site` value and no plugin), and the `search_jobs` description at line 61 names Sercanto too. A caller that follows the guide gets the API's 400. No test checks the ids in the guide. Read from code; the 400 was not triggered.
- **Two script tests hold less than they say.** `setupSteps` in `scripts/__tests__/ci-workflow.spec.ts:54` looks for `run: npm ci` on one line; `ci.yml` writes `run: |` and `npm ci` on two, so it returns an empty string for every job and the "same setup steps" assertion compares nothing (measured: empty for all nine jobs). The version test (`release-workflow.spec.ts:320-326`) holds three literals together and misses `apps/api/src/health/health.controller.ts:33`, which falls back to `'0.1.0'` when `npm_package_version` is unset, and the image starts with `node`, not npm; it also misses `apps/mcp/package.json` and the root entries of `package-lock.json`.
- **The rate-limit tracker ignores the throttler's own IPv6 grouping.** `GqlThrottlerGuard.getTracker` returns `req.ip` as it is (`apps/api/src/auth/gql-throttler.guard.ts:53`). The installed `@nestjs/throttler` (6.8.0) ships `normalizeIp`, which its default tracker uses to count an IPv6 client by its /64.
- **The audit register is behind.** A triage on 2026-12-04 found six rows that are fixed and not marked, and nine places where the register contradicts itself, the log, the spec or the code. Line 21 still says nothing has been pushed.

## 2. Scope

1. **A boot check for `REDIS_URL`** (§4.1).
2. **A time limit on every cache read and write, client options that fail fast, and Redis errors in the log** (§4.2).
3. **The fork's own crawler identity** (§4.3).
4. **Correct source ids in the MCP guide, and a test that keeps them correct** (§4.4).
5. **The two script tests made to hold what they say, and the IPv6 tracker** (§4.5).
6. **The audit register brought up to date**, and Spec 10005 §4.4's Redis row rewritten for the new behaviour (§4.6).
7. **The first release, `v0.1.0`, carries the above** (owner, 2026-12-04, Q-144). Spec 10005's Task 12 Steps 3 to 6 (the tag, the public packages, the published images measured, the hand-over) run after this spec's tasks land, on the commit that holds them (§6).

Every changed upstream file gets or extends a row in `docs/upstream-review/deviations.md`.

## 3. Non-goals

- **`/ready` does not depend on Redis.** The cache is optional. A Redis blip would take every pod out of service.
- **The v6 Redis adapter.** `@keyv/redis` 6.1.0 needs `keyv` 6, and `cache-manager` 7.2.9, the newest, depends on `keyv ^5.6.0`.
- **`createKeyvNonBlocking`.** Measured: the first read still hangs with a wrong password and with a host that does not resolve.
- **A retry loop or a circuit breaker around the cache.** A read that times out is a miss.
- **The code rename.** `@ever-jobs/*`, the `EVER_JOBS_*` variables, the `everjobs://` resource URIs, the MCP server name and the cache key prefix stay. 23,145 uses of the scope in 8,497 files would need a rewrite on every upstream port.
- **Deleting the browser User-Agent strings in about 259 plugins (RULE-3).** They are live under the `legacy` preset, and the files are upstream's.
- **A linter (RULE-6), required status checks on `develop`, and a search that stops when its caller disconnects** (register lines 163 and 169). Each is the owner's call and a spec of its own.
- **`@apollo/server` past 5.5.1.** A peer conflict holds it until `@nestjs/apollo` 14 (`docs/log.md`, "Why npm held `@apollo/server` at 5.5.1").
- **The wording of the empty-Bearer answer**, and upstream's `.deploy/k8s/k8s-manifest.prod.yaml`.

## 4. Contracts

### 4.1 `REDIS_URL` at boot

`assertEnv` (`apps/api/src/config/env-check.ts`) gains one check, run when `REDIS_URL` is set and not blank.

| `REDIS_URL` | Result |
| --- | --- |
| Unset, empty or only whitespace | No check and no Redis client. `configuration.ts:108` reads `process.env.REDIS_URL \|\| null` today, so a value of one space is truthy and reaches the client; it trims first |
| Parses with `new URL`; protocol `redis:` or `rediss:`; a hostname that is not empty; a path that is empty, `/` or `/<digits>` (the database number); no query and no fragment; and the user and password decode with `decodeURIComponent` | Boot continues |
| Anything else | The boot stops with the existing one-line `Invalid environment:` error and the problem `REDIS_URL is not a valid redis:// or rediss:// URL (value not shown)` |

`new URL` alone is not enough (measured on Node 26.14.0). `redis://u:123/ss@h:6379`, a password that begins with digits and holds an unencoded `/`, parses as host `u`, port 123 and path `/ss@h:6379`, and the Redis client then throws on the path. `redis://h/abc`, `redis:foo` and `redis://` parse too. The hostname and path rules refuse all four. One case no check can see: `redis://default:12345?x@h`, a numeric password with an unencoded `?`, parses as host `default` and port 12345. The no-query rule refuses that one; the same password with nothing after the digits is a well-formed URL for the wrong host, and §4.2 is what bounds it.

Rules:

1. No part of the value appears in the problem text, in the thrown error or in the log.
2. The check runs before the cache module builds its client, as every `assertEnv` check does (`configuration.ts:34`).
3. It runs whenever `REDIS_URL` is set, whatever `ENABLE_CACHE` says, because the module builds the client either way (`cache.module.ts:31`).

### 4.2 Cache reads, writes and errors

| Item | Contract |
| --- | --- |
| Time limit | `CacheService.get` and `set` each give the store at most `CACHE_OP_TIMEOUT_MS`, 2,000 by default. A value that is not a whole number from 1 to 60000 stops the boot through `assertEnv` |
| A read that passes the limit | Returns `null`, a miss. The search runs uncached. One warning is logged with the limit, and never the URL |
| A write that passes the limit | Returns. One warning is logged |
| The timer | Cleared when the store answers first, so no timer outlives its call |
| Client options | The Redis client is built with its offline queue disabled, a socket connect timeout and the adapter's `connectionTimeout`, all taken from the same limit. Passing the adapter an options object and not a URL string drops the adapter's own reconnect strategy (it is applied only to a string, `@keyv/redis/dist/index.cjs:124-162`), and the client's default applies; the figures below were measured in that form. Measured with these: a Redis that stopped after a healthy start fails a read in about 1 ms instead of never; a wrong password, a silent server and a late Redis each cost at most the limit per call; a good connection costs the same 6 to 8 ms as before; a Redis that comes up late is used once it answers |
| Errors from the store | The module listens for the `error` event on the `Keyv` instance it builds, which re-emits its store's errors, and logs each distinct message at warn, at most once a minute. It remembers at most 50 distinct messages. A Redis error message names the host and port (`ECONNREFUSED host:6379`), which is acceptable; the password and the URL never appear (measured: 0 occurrences in every error text) |
| Metrics | A read that times out counts as a cache miss, as any miss does. A new counter beside `ever_jobs_cache_hits_total`, named `ever_jobs_cache_timeouts_total` (property `cacheTimeoutsTotal`) with label `op` (`get` or `set`), counts the timeouts |
| What a caller sees | With Redis wrong or down a search answers as it would with the cache off, up to two limits slower (one read, one write, both awaited before the response). A `captureRaw` search skips the read and still awaits the write, so it is up to one limit slower. REST, NDJSON and GraphQL all go through `CacheService`, so one change covers the three. `/health` and `/ready` are unchanged |
| A write that lands late | A `set` that passed its limit may still store its value when Redis answers. That is harmless: the value is the one the search computed |

The time limit is the guard. The client options make the common outage cheap, and they depend on behaviour of `@keyv/redis` 5 that version 6 changes, so the limit must hold without them: a test proves it with a store that never answers.

### 4.3 Crawler identity

Option E of `docs/questions.md`, Q-143, which the owner chose on 2026-12-04.

| Item | Value |
| --- | --- |
| Product token | `Trommel` |
| Version | `1.0`, unchanged |
| Information URL | `https://github.com/jrmatherly/Trommel/blob/develop/docs/CRAWLER.md`, a new page written for a site operator |
| Default User-Agent | `Mozilla/5.0 (compatible; Trommel/1.0; +https://github.com/jrmatherly/Trommel/blob/develop/docs/CRAWLER.md)`. The form is kept: the IETF crawler best-practices draft uses it in its example, and it is the smallest change |
| `docs/CRAWLER.md` | Says what the crawler is and that this is a fork run by its operators, not by upstream; what it fetches (public job postings); how it paces itself and that a 429 with `Retry-After` pauses it; that robots.txt is not read under the default preset and how an operator of the crawler turns it on; and how to ask for it to stop (the repository's issues, and the contact in the User-Agent when one is set). It names no person |
| README | The "For website operators" section and the note at the top name `Trommel/1.0` and point at `docs/CRAWLER.md`. They say `EverJobs/1.0` today and send a reader to upstream |
| robots.txt group | `robotsProductToken` returns `Trommel` for a User-Agent that carries either token, `Trommel` or the old `EverJobs`. A group for either name is obeyed where robots.txt is on, so a site that wrote a rule for `EverJobs` keeps it. Under the default preset robots.txt is off (`defaults.ts:77`), so this changes nothing on the wire there |
| Keywords | `default` and a new `trommel` expand to the default. `everjobs` stays as an alias of the default |
| A deployment that pasted the old default string into `EVER_JOBS_CRAWL_USER_AGENT` | It is sent as written, and it no longer gets the contact, which is inserted only into a string equal to the default (`policy-schema.ts:405-415`). The boot warning that exists for a custom string says so |
| The two plugins that can send a copy of the old default | `source-ats-wttj` (`wttj.constants.ts:160`) and `source-remoteok` (`remoteok.constants.ts:10`) declare the old string as their own User-Agent and send it when an operator switches their opt-in on. Both take the new default. After that no request's User-Agent names upstream under the default preset; Careerjet's `user_agent` API parameter still does when `CAREERJET_AFFID` is set (a register row) |
| Other copies in plugin source | Seven more plugin source files hold the old string (nine in all, measured). They reach the wire only under the `legacy` preset or `plugin` mode, which this deployment does not use, and they are upstream's files. Left as they are, with a register row |
| Constant and variable names | Unchanged (`EVER_JOBS_UA_PRODUCT`, `EVER_JOBS_CRAWL_USER_AGENT`, `EVER_JOBS_CRAWL_CONTACT`): the rename is a non-goal |
| What the deployment sets | `EVER_JOBS_CRAWL_CONTACT` to the repository's issues URL or a role address, never a personal e-mail. `EVER_JOBS_CRAWL_FROM` unset. `EVER_JOBS_CRAWL_USER_AGENT` unset: a custom string in the `Mozilla/5.0 (compatible; …)` form is matched in robots.txt as `Mozilla`, not by its own name (`robots.ts:216-218`). Spec 10005 §4.4 gains these rows |

What the owner accepted with this choice. An honest identity puts the repository's address, which is under his personal account, beside his cluster's outgoing address in the logs of every site the crawler visits. The two ways to avoid that are to keep naming upstream, who cannot stop this deployment, or to send a browser's string. A contact that is the issues URL or a role address keeps a personal e-mail out of those logs. Anyone else who runs the public image sends the same URL.

Not in this spec: turning robots.txt on for the deployment, which the same draft and Cloudflare's verified-bot policy expect and which costs a fetch per host against the search deadline (`docs/CRAWL_POLICY.md`); signed requests (Web Bot Auth), which need a key directory on a host the owner controls; and published address ranges.

### 4.4 MCP guide

1. `ziprecruiter` becomes `zip_recruiter` in the guide text, and `sercanto` is removed from the guide and from the `search_jobs` description.
2. A script test reads every id listed under the guide's source-type headings and fails when one is not a `Site` value.
3. `jobsdb` and `techcareers` stay named: both are `Site` values, and `list_sources` with a query finds them.

### 4.5 Script tests and the tracker

| Item | Contract |
| --- | --- |
| `setupSteps` | Cuts at the line that is `npm ci` alone. A control assertion fails when the block it returns does not contain `npm ci`, so an empty match cannot pass again |
| Version literals | The test also holds `apps/mcp/package.json`, the two root entries and the `apps/mcp` entry of `package-lock.json`, and the fallback in `health.controller.ts` to the version in `package.json` |
| IPv6 tracker | A request with no valid key is tracked by `normalizeIp(req.ip, this.ipv6SubnetPrefix)`. A keyed request is tracked by key, as today |

### 4.6 Records

1. The register's stale rows are marked with the commit that fixed each, and its contradictions are corrected, each checked against the code first. The rows this spec fixes are marked when their task lands.
2. Spec 10005 §4.4's `ENABLE_CACHE`, `REDIS_URL` row is rewritten for §4.1 and §4.2: a URL that does not parse stops the boot without printing it, and a wrong or dead Redis costs time and never a hang.
3. `docs/DEPLOYMENT.md` names `CACHE_OP_TIMEOUT_MS` and `EVER_JOBS_CRAWL_CONTACT`.

## 5. Test plan

No task runs a `*.e2e-spec.ts` or sends a request to a real job site. A container runs with `--network none` and no published port, or on a Docker network created with `--internal`. A password in a test is made up and is never printed: its occurrences are counted.

"The baseline" is the type check with 0 errors, `npm run test:scripts`, `npm run test:core` and Jest on `apps/mcp` and `apps/cli`. A count may rise and never fall. At `94cff53e` `test:scripts` has 28 suites and 442 tests (measured), and `test:core` had 194 suites and 6,962 tests at `aec0c75d`, which differs from `94cff53e` in docs only.

| Task | Unit box | Live box |
| --- | --- | --- |
| 1 Spec folder | `npm run lint:docs` passes | n/a |
| 2 Boot check | `env-check.spec.ts`: unset, empty and whitespace pass; `redis://` and `rediss://` with user, password and a database number pass; each of these fails with the fixed text: an unencoded `/` in the password (`pa/ss`), the same after digits (`123/ss`), a numeric password with `?`, a bad port, `http://`, `redis://h/abc`, `redis:foo`, `redis://`, a bare word, and a `%` that is not an escape; the thrown message holds the password 0 times; the check runs with `ENABLE_CACHE=false`. A test of `configuration.ts`: a whitespace `REDIS_URL` yields `null` | In an image built from the commit, with `--network none`: a `REDIS_URL` with an unencoded `/` exits 1, and the password occurs 0 times in the output |
| 3 Cache limit | `cache.service.spec.ts` with a store that never answers and Jest fake timers: `get` returns `null` at the limit and logs once, `set` returns at the limit, the timeout counter rises, and no timer is left pending when the store answers first. A read that times out raises the miss counter too. `env-check.spec.ts`: a malformed `CACHE_OP_TIMEOUT_MS` stops the boot. A new `cache.module.spec.ts` (none exists today): the module built with a `REDIS_URL` passes the three client options; an `error` emitted twice within a minute is logged once, a different message is logged too, and neither line holds the URL | Redis 8 and the image on an `--internal` network, with the cache built by the application's own `AppCacheModule` in a Nest application context inside the container, not by a copy of it: a read with a wrong password, with a host that does not resolve, and after Redis is stopped each returns within the limit plus 500 ms; a good connection stores one key and reads it back |
| 4 Identity | The crawl specs that name the default User-Agent pass with the new value (`crawl-robots.spec.ts`, `crawl-env.spec.ts`, `http-client-crawl-policy.spec.ts` and the golden fixture `crawl-resolve-golden-1690.json` type the literal in). `robotsProductToken` returns `Trommel` for the default and for a string carrying the old `EverJobs` token; a robots.txt group for `Trommel` and one for `EverJobs` each match. `everjobs` and `trommel` expand to the default. The WTTJ and RemoteOK plugin suites pass with the new string. A script test fails when `docs/CRAWLER.md` is missing or the default User-Agent's URL does not end with its path | n/a |
| 5 MCP guide | The new script test passes, and fails when `sercanto` is put back (shown once, then reverted). Jest on `apps/mcp` passes | n/a |
| 6 Tests and tracker | `ci-workflow.spec.ts` passes, with the control assertion. The version test passes with the added places. `gql-throttler.guard.spec.ts`: two addresses in one /64 share a tracker, and an IPv4-mapped address is tracked as IPv4 | n/a |
| 7 Records | `npm run lint:docs` passes | n/a |
| 8 Whole-change review | The baseline, with counts | Both images rebuilt from the last commit; the Spec 10005 §4.4 rows that Task 3 changes are re-measured |
| 9 Push and hand back | n/a | CI green on `origin` for the commit that holds Tasks 2 to 8. The release itself is Spec 10005 Task 12 Steps 3 to 6, and its measurements include the cache rows Task 3 changed |

## 6. Owner steps

Each push and each tag needs its own yes.

1. **The release order is decided** (`docs/questions.md`, Q-144, owner, 2026-12-04): these changes go into `v0.1.0`. No version is bumped, and no tag is cut before this spec's tasks land. The cost the owner accepted: `release-image.yml` runs for the first time after the fix work, so a fault in it is found later.
2. **The crawler's identity is decided** (Q-143, owner, 2026-12-04): option E, as §4.3 states it. What the deployment sets for the contact is the owner's to supply: the repository's issues URL or a role address.
3. **Push `develop`** when the tasks are committed and the baseline holds, and read the CI run.
4. **Then Spec 10005 §6 items 6 to 8**: tag `v0.1.0` on the commit pushed last once CI is green, make the two packages public, and hand over the two pinned references with Spec 10005 §4.4.

## 7. Risks

- **The client options change with the adapter.** A later move to `@keyv/redis` 6 changes how `connectionTimeout` and reconnects behave. The time limit in `CacheService` holds either way, and Task 3's test of it does not use Redis.
- **Up to two limits of delay per search while Redis is down.** A read and a write each wait out the limit when the client options do not fail them first. `CACHE_OP_TIMEOUT_MS` lowers it.
- **A timed-out call's promise stays pending underneath.** With the offline queue disabled a command fails while the client is disconnected, so nothing queues behind it. Measured for the outage case; the silent-server case holds one pending connect at a time.
- **A site that knows the old name.** A site that allowed `EverJobs` by name in a firewall or an allow-list does not know `Trommel`; none is known. A robots.txt rule for `EverJobs` is still obeyed (§4.3).
- **The name.** `Trommel` was not checked against the names of existing crawlers.
- **Upstream ports.** `cache.module.ts`, `cache.service.ts`, `defaults.ts` and `apps/mcp/src/index.ts` are upstream's. Each change is a deviations row and a hand merge on a later port.
- **Timings are from arm64.** The published image is `linux/amd64`. Task 8 measures on the image built locally; the published one is measured in Spec 10005 Task 12 Step 5 (done 2026-12-05 for the success path; the failure timings stay from arm64).
