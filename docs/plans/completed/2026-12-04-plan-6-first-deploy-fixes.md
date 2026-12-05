# Plan 6: first-deploy fixes (Spec 10006)

Written 2026-12-04, after the first push. Done 2026-12-05: released as `v0.1.0` on `94357c41`.

**Goal.** `v0.1.0`, the first release and the first version the cluster deploys, does not hang when Redis is wrong or down, does not print a Redis password, tells a site operator who is really crawling, and gives an MCP caller source ids that exist.

**Order (owner, 2026-12-04, Q-144).** These changes go into `v0.1.0`. No tag is cut until Tasks 2 to 8 are on `origin` with CI green; then Spec 10005 Task 12 Steps 3 to 6 run.

**Read first.** [The spec](../../../.specify/specs/10006-first-deploy-fixes/spec.md) §1 to §4 and §6, and Q-143 and Q-144, both answered, in [`docs/questions.md`](../../questions.md). The measurements behind the spec are in [`docs/log.md`](../../log.md), "Research after the first push".

**Rules for every task.** No request to a real job site, and `EVER_JOBS_E2E` is never set. A container runs with `--network none` and no published port, or on a network made with `--internal`. A password is made up and never printed. `npm run test:core -- --maxWorkers=4`, never a bare `npx jest`. Each task ends with `npm run lint:docs` when it changes a doc, and a commit only when the owner asks.

## Tasks

### Task 1: Spec folder

- [x] `.specify/specs/10006-first-deploy-fixes/` with `spec.md`, `plan.md` and `tasks.md`; rows in `docs/index.md`; Q-143 and Q-144; the log section.

### Task 2: Boot check for `REDIS_URL` (§4.1)

Files: `apps/api/src/config/env-check.ts`, `apps/api/src/config/__tests__/env-check.spec.ts` (find the spec with `git ls-files '*env-check*'`).

- [x] **Step 1: Write the failing tests** for each row of §5 Task 2, including one that asserts the thrown message does not contain the made-up password.
- [x] **Step 2: Add the check** after the `API_KEY_HEADER_NAME` check: when `REDIS_URL` is set and not blank, `new URL(value)` in a `try`; require `redis:` or `rediss:`, a non-empty `hostname`, a `pathname` matching `/^\/?\d*$/`, an empty `search` and `hash`; and `decodeURIComponent` the username and password. On any failure push the fixed problem text. Catch without using the error: Node's error carries the URL. Before relying on the no-query rule, confirm in `node_modules/@redis/client/dist/lib/client/index.js` (the URL parser, near lines 128 to 166) that the client reads no query parameter; if it reads one, allow it and say so in the spec.
- [x] **Step 2b: Trim in `configuration.ts:108`** so a whitespace `REDIS_URL` is `null`, with one test.
- [x] **Step 3: Run** `npx jest apps/api/src/config --maxWorkers=2`. Expected: PASS.
- [x] **Step 4: Live box.** Build the API image, run it with `--network none` and a `REDIS_URL` whose password holds an unencoded `/`, and count the password in the output with `grep -c`. Expected: exit 1, count 0.
- [x] **Step 5: Records.** Extend the deviations row on `configuration.ts` and the boot check (it begins "`configuration.ts` `parseBool`"). Log section. Commit: `fix(api): stop the boot on a REDIS_URL that does not parse, without printing it`

### Task 3: Cache time limit, client options, errors (§4.2)

Files: `apps/api/src/cache/cache.service.ts`, `cache.module.ts`, the existing `cache.service.spec.ts`, a new `cache.module.spec.ts` (none exists), `apps/api/src/config/env-check.ts`, `configuration.ts`, `apps/api/src/metrics/metrics.service.ts`.

- [x] **Step 1: Read the installed adapter** for the option names before writing any: `node_modules/@keyv/redis/dist/index.d.ts` (`connectionTimeout`, `throwOnConnectError`) and `node_modules/@redis/client` (`socket.connectTimeout`, `disableOfflineQueue`). The research used `new KeyvRedis({ url, socket: { connectTimeout }, disableOfflineQueue: true }, { connectionTimeout })`; confirm that shape against the types. The object form drops the adapter's own reconnect strategy (`@keyv/redis/dist/index.cjs:124-162` applies it only to a string) and the client's default applies; the research measured that form and it recovered when Redis came up late.
- [x] **Step 2: Write the failing tests.** A store whose `get` and `set` never resolve, with Jest fake timers: `get` returns `null` at the limit and warns once; `set` returns at the limit; the counter rises by one for each; when the store answers first, `jest.getTimerCount()` is 0 afterwards.
- [x] **Step 3: Add the limit** as one private helper in `CacheService` that races a promise against a timer and clears the timer in a `finally`. `get` and `set` call it. No retry.
- [x] **Step 4: `CACHE_OP_TIMEOUT_MS`.** Read it in `configuration.ts` beside the other cache settings, default 2000, and check it in `assertEnv` with the existing `checkInt` (1 to 60000).
- [x] **Step 5: Client options and the `error` listener** in `cache.module.ts`. Listen on the `Keyv` instance (it re-emits its store's errors, `keyv/dist/index.cjs:302`). The listener logs through a Nest `Logger`, the message only, at most once a minute per distinct message, and keeps at most 50 messages. Test it in `cache.module.spec.ts` with fake timers.
- [x] **Step 6: The counter** `ever_jobs_cache_timeouts_total` (property `cacheTimeoutsTotal`) with label `op`, beside `cacheHitsTotal` in `metrics.service.ts:114-124`. A timed-out read also raises `cacheMissesTotal`.
- [x] **Step 7: Run** `npx jest apps/api/src/cache apps/api/src/config --maxWorkers=2`, then `npm run test:core -- --maxWorkers=4`. Expected: PASS, counts not lower.
- [x] **Step 8: Live box.** Redis 8 with a made-up password and the image on an `--internal` network. Inside the API container, create a Nest application context from the image's own `AppCacheModule` (not a hand-built copy) and time one `get` for: a good URL, a wrong password, a host that does not resolve, and a good URL after `docker stop` on Redis. Expected: each failing case returns within the limit plus 500 ms; the good case stores and reads one key. Remove the containers and the network.
- [x] **Step 9: Records.** A deviations row for the two cache files. Log section with the timings. Commit: `fix(api): bound every cache read and write, and log Redis errors`

### Task 4: Crawler identity (§4.3)

Q-143 is answered (owner, 2026-12-04): option E. Files: `packages/common/src/http/crawl/defaults.ts`, `robots.ts`, a new `docs/CRAWLER.md`, `README.md`, `docs/CRAWL_POLICY.md`, the two plugin constants, and every spec that types the old default in.

- [x] **Step 1: Find every place the old value is asserted or sent**: `git grep -n "EverJobs\|ever-jobs/ever-jobs" -- packages apps scripts ':!*.md'`. Most hits are not the User-Agent (`everjobs://` URIs, the cache key prefix, the spec-ranges rows): leave those. List the ones changed in the commit body.
- [x] **Step 2: Write `docs/CRAWLER.md`** with the content §4.3 names, and its row in `docs/index.md`. It names no person.
- [x] **Step 3: Write the failing tests**: the cases of §5 Task 4, and a script test that `docs/CRAWLER.md` exists and the default's URL ends with its path.
- [x] **Step 4: Change `defaults.ts`**: the product, the URL (the version stays) and the `trommel` keyword. Keep `everjobs`.
- [x] **Step 5: `robots.ts`**: `OUR_PRODUCT` matches `Trommel` or `EverJobs`; `robotsProductToken` returns the current product for either. Check how a robots.txt group is matched against the returned token, so a group written for `EverJobs` is still selected: if matching is on one token only, match the group against both names.
- [x] **Step 6: The two plugin constants** (`wttj.constants.ts:160`, `remoteok.constants.ts:10`) take the new string. Run each plugin's suite: `npx jest --testPathPatterns 'packages/plugins/source-ats-wttj/' --testPathIgnorePatterns e2e-spec`, and the same for `source-remoteok`.
- [x] **Step 7: Update the specs and the golden fixture** found in Step 1, the README's operator section and its top note, and `docs/CRAWL_POLICY.md` where it shows the default.
- [x] **Step 8: Run** `npx jest packages/common --maxWorkers=4`, `npm run test:scripts` and `npm run test:core -- --maxWorkers=4`.
- [x] **Step 9: Records.** Deviations rows for `defaults.ts`, `robots.ts`, the README section and the two plugin files. A register row for the seven plugin copies left alone. Spec 10005 §4.4 gains the `EVER_JOBS_CRAWL_CONTACT`, `EVER_JOBS_CRAWL_FROM` and `EVER_JOBS_CRAWL_USER_AGENT` rows. Commit: `feat(common): identify the crawler as Trommel, with a page for site operators`

### Task 5: MCP guide (§4.4)

Files: `apps/mcp/src/index.ts`, `scripts/__tests__/mcp-sources.spec.ts`.

- [x] **Step 1: Write the failing test.** Read `index.ts` as text, take the ids on each line of the guide that begins `- **` under its source-type heading, drop the trailing words that are not ids (the ATS line ends `recruiterflow, and more`: strip a final `and more` and any entry holding a space), and expect each to be a `Site` value. Expected: FAIL on `ziprecruiter` and `sercanto` only; a replay without the strip rule also failed on `and more`.
- [x] **Step 2: Fix the two ids** in the guide, and drop Sercanto from the `search_jobs` description.
- [x] **Step 3: Run** `npm run test:scripts` and `npx jest apps/mcp --maxWorkers=2`. Expected: PASS.
- [x] **Step 4: Records.** Extend the deviations row on the MCP source list. Commit: `fix(mcp): name only source ids that exist in the guide`

### Task 6: Script tests and the tracker (§4.5)

- [x] **Step 1: `setupSteps`.** Cut at the line matching `/^\s*npm ci\s*$/m`, and add `expect(setupSteps(core)).toContain('npm ci')`. Run `npx jest scripts/__tests__/ci-workflow.spec.ts --maxWorkers=2`. Expected: PASS; the research found the three blocks identical (441 characters each).
- [x] **Step 2: Version literals.** Add `apps/mcp/package.json`, the lockfile's root `version`, `packages[""].version` and `packages["apps/mcp"].version`, and the `'0.1.0'` fallback in `health.controller.ts` to the existing test.
- [x] **Step 3: Tracker.** `return normalizeIp(req.ip, this.ipv6SubnetPrefix)` with the import from `@nestjs/throttler`; check the import path against `node_modules/@nestjs/throttler/dist/index.d.ts` first. One case in the guard's spec covers both (done that way: two addresses in one /64, and an IPv4-mapped address).
- [x] **Step 4: Run** `npm run test:scripts` and `npx jest apps/api/src/auth --maxWorkers=2`.
- [x] **Step 5: Records.** Deviations rows extended for `ci-workflow.spec.ts` and the guard. Commit: `test: make the setup-steps and version checks hold, and group IPv6 clients by /64`

### Task 7: Records (§4.6)

- [x] **Step 1: The register.** For each row the 2026-12-04 triage called stale (FND-1, FND-2, FND-3, line 154, line 105's remainder, line 177, line 142's MCP half) and each of its nine contradictions (the log section lists them), check the code or the commit, then correct the row. Mark the rows Tasks 2 to 6 fixed.
- [x] **Step 2: Spec 10005 §4.4**, the `ENABLE_CACHE`, `REDIS_URL` row, rewritten from Task 3's measurements.
- [x] **Step 3: `docs/DEPLOYMENT.md`** names `CACHE_OP_TIMEOUT_MS` and `EVER_JOBS_CRAWL_CONTACT`.
- [x] **Step 4: Lint, commit.** `docs: bring the audit register and the deployment contract up to date`

### Task 8: Whole-change review

- [x] One independent review of the diff from the commit before Task 2 to HEAD, briefed with the spec and the diff, not with conclusions. One fix wave.
- [x] The baseline, with counts. Both images rebuilt.

### Task 9: Owner steps and close-out (§6)

- [x] **Step 1: Push `develop`**, on the owner's word, and read the CI run. A red job is fixed in a new commit.
- [x] **Step 2: Hand back to Spec 10005 Task 12.** Its Step 3 tags `v0.1.0` on the commit pushed last, on the owner's word; its Step 5 measures the published images, and here it also re-measures the cache rows of Spec 10005 §4.4 that Task 3 changed. No version is bumped.
  - The hand-back is done and `v0.1.0` is tagged. The cache rows were re-measured on the published image with Spec 10005 Task 12 Step 5 on 2026-12-05: a write and a hit through Redis 8, no timeout warning; the failure timings stay from the arm64 builds.
- [x] **Step 3: Close-out.** Status `done` in the three spec files, this file moved to `docs/plans/completed/`, links updated, log and register notes, commit. This commit comes after the tag or before it; if before, it is pushed and CI is green on it first, because the tag goes on the commit pushed last.

## Not in this plan

- `/ready` reflecting Redis, the v6 Redis adapter, a retry or breaker around the cache.
- The code rename beyond the crawler's identity.
- RULE-3's deletion, a linter, required status checks on `develop`.
- A search that stops when its caller disconnects (register lines 163 and 169).
- `@apollo/server` past 5.5.1.

## Unproven

- **The request-level hang.** That a whole search never finishes with Redis down is read from code. Task 3's live box measures the cache call, not a search; a search against a stub source would measure the request.
- **A host that drops packets.** Not measured; the silent-server case stands in for it.
- **`rediss://`, cluster and sentinel.** Not tested.
- **The 400 for a bad source id through the MCP server.** Read from code.
- **The guard order.** That `ApiKeyGuard` runs before the throttler, so a keyless request is refused before it is counted, is read from `app.module.ts` and not run.
- **Timings on `linux/amd64`.** Every measurement so far is from arm64.
