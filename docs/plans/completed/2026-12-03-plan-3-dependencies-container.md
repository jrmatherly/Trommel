# Dependencies and Container Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. The owner chose subagent-driven execution on 2026-12-03. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the known advisories that a minor or patch update can close, move Node to 26.14.0, make both images run as a non-root user, and make the API image default to auth on, rate limiting on and docs off.

**Architecture:** The lockfile moves first, then each `overrides` pin moves in its own commit so a regression bisects to one package. The Dockerfile then changes in three commits (Node, user and prune, defaults). The defaults change by `ENV` lines alone. There is no entrypoint script. An image with auth on and no keys relies on plan 2 Task 3, which makes every non-probe request answer 503 and logs an error line at boot.

**Tech Stack:** npm 11 workspaces and `overrides`, Docker multi-stage on `node:26.14.0-alpine`, tini, Jest (`npm run test:scripts`).

**Spec:** `.specify/specs/10003-dependencies-container/` (Task 1 creates it). Evidence is in the [findings register](../2026-12-03-audit-findings.md): FND-4 and DEP-1 to DEP-10.

## What changes, in landing order

No commit happens before the owner approves this plan. The plans land in order 1, 2, 3, 4. Plan 1 must have landed first (spec band 10000 to 19999, `node_modules`, `.node-version` at 26.14.0). Three tasks here depend on plan 2: Task 6 needs plan 2 Task 3, Task 6 Step 5's docs check follows plan 2 Task 13, and Task 7 follows plan 2 Task 4. Everything else in this plan is independent of plan 2.

| Task | Change | Finding | Depends on | Files it may touch |
| --- | --- | --- | --- | --- |
| 1 | Spec folder 10003 | all | plan 1 | `.specify/specs/10003-dependencies-container/`, `docs/index.md`, `docs/log.md` |
| 2 | In-range update | DEP-1 | 1 | `package-lock.json` |
| 3 | Six override pins, one commit each | DEP-2 | 2 | `package.json`, `package-lock.json` |
| 4 | Node 26.14.0 | FND-4 | 1 | `Dockerfile`, `.deploy/mcp/Dockerfile`, `.github/workflows/ci.yml` |
| 5 | API image: `node` user, tini, prune | DEP-4 | 4 | `Dockerfile` |
| 6 | API image defaults closed | DEP-5 | 5, plan 2 Tasks 3 and 13 | `Dockerfile`, `.env.example`, `docker-compose.yml` |
| 7 | MCP image from the lockfile, `node` user | DEP-6 | 2, 4, plan 2 Task 4 | `.deploy/mcp/Dockerfile` |
| 8 | `.dockerignore` | DEP-7 | 1 | `.dockerignore` |
| 9 | CI token permissions | DEP-8 | 4 | `.github/workflows/ci.yml` |
| 10 | Broken local entry points and `make lint` | DEP-9 | 5 | `docker-compose.dev.yml`, `Makefile` |
| 11 | `npm run cli` starts | register, "Found while fixing" | 1 | `package.json` (`scripts.cli`) |

Task 6 changes what a person running the image sees. The owner confirmed its defaults on 2026-12-03 (register, "Owner decisions", item 8), so it commits once its live boxes pass. DEP-3 is deferred and nothing here plans for it. DEP-10 is deferred (see "Not in this plan").

## Decisions, confirmed 2026-12-03

1. **No entrypoint script.** An empty key list has one behaviour, in the app (plan 2 Task 3: 503 on every non-probe request and an error line at boot), so the image adds no second rule and no exit code of its own.
2. **Image defaults.** Auth on, rate limiting on, Swagger and Scalar off, because an image that ships open is the finding (DEP-5) and an operator can turn each back on with one variable.
3. **The workspace stack keeps today's behaviour through `jobs.env`, not through the compose file.** It relied on the image for rate limiting off and docs on. The owner decided on 2026-12-03 that nothing is hard-coded in `docker-compose.yml`: the compose file already loads `jobs.env` through `env_file`, the template `jobs.env.example` now sets the four values, and the owner copies them into `jobs.env`. Task 6 Step 5 checks the result without reading that file.

## Global Constraints

- Every command runs as `mise exec node@26 -- <command>`. The type check is `NODE_OPTIONS=--max-old-space-size=4096 mise exec node@26 -- npx tsc --project tsconfig.typecheck.json --noEmit`.
- The baseline checks, called "the baseline" below, and their counts at `441f629d`: type check 0 errors; `npm run test:scripts` 22 suites and 339 tests; `npm run test:core` 6,390 passed and 4 skipped; `npx jest --testPathPatterns 'apps/mcp/' --testPathIgnorePatterns e2e-spec` 135 tests. Plans 1 and 2 added tests: at `86e6c564` `test:core` is 187 suites and 6,582 tests. A count may rise and must never fall.
- Never run a `*.e2e-spec.ts`. Never send a request to a real job site. A live check uses `/health`, a request that is rejected before a search starts (403, 400 or 503), or a `tools/list` call. A missing or wrong API key answers 403 (`apps/api/src/auth/api-key.guard.ts:149`).
- The unit of evidence for a dependency change is the `npm audit --json` severity counts before and after, pasted into the commit body. Remaining counts are measured, never predicted.
- `package.json` changes only inside `overrides`, plus the one `scripts.cli` line in Task 11. No dependency range changes and no major upgrade.
- Fork convention: one row per fix in `docs/upstream-review/deviations.md`, no commit trailer, no marker comment in the changed file. `Since` is the commit date.
- Commits are Conventional Commits. A message that names the read-only remote together with a git verb goes in a file and is passed with `git commit -F`.
- Docker checks build a side image (`ever-jobs-api:plan3`) and publish on `127.0.0.1:3901`. They do not touch the workspace stack until Task 6 Step 5.
- `.env` and `jobs.env` cannot be read or written by an agent. A step that needs one is an owner step.

## Review Focus

No task's unit tests exercise these. Each is pinned by the step named.

1. A source plugin that depends on axios behaviour that changed between 1.18.1 and the updated version: redirect handling (`beforeRedirect`, `maxRedirects` in `packages/common/src/http/http-client.ts`), header normalisation, decompression. Plugins are mocked in their specs, so only `test:core` covers the shared client. Task 2 Step 5 runs the whole source-plugin unit suite once, and the first live search after landing is an owner check.
2. A module that is imported lazily and sits only in `devDependencies`. The pruned image boots and fails on first use. Task 5 Step 4 resolves every external `require` in the bundle inside the pruned image.
3. The `better-sqlite3` native build on Alpine, read by the `node` user, writing to `/app/data`. Task 5 Step 5.
4. Prisma's generated client (`node_modules/.prisma/client`) after `npm prune --omit=dev`. Task 5 Step 5.
5. The workspace stack (`docker-compose.yml` in the repo's parent folder): it relies on the image for docs being on and rate limiting being off, and its `jobs-data` volume may be owned by root. Task 6 Steps 4 and 5.

---

### Task 1: Spec folder 10003

**Files:**
- Create: `.specify/specs/10003-dependencies-container/spec.md`, `plan.md`, `tasks.md`
- Modify: `docs/index.md`, `docs/log.md`

- [ ] **Step 1: Write `spec.md`.** H1 `# Spec 10003 — Dependencies and container`, then within 40 lines a table with `Spec ID | 10003`, `Status | Draft`, `Last updated | <date>`. Sections: Problem (FND-4, DEP-1, 2, 4 to 9, one line each), Scope (the eleven tasks), Non-goals (DEP-3, DEP-10, action SHA pinning, closing CORS), Contracts (the image `ENV` table in Task 6, the `.env.example` fork block, and what a deployment must set, from "Not in this plan"), Test plan (the unit, live and perf boxes below).
- [ ] **Step 2: Write `plan.md`** as an H1, the same table, and a pointer: "The implementation plan is `docs/plans/2026-12-03-plan-3-dependencies-container.md`." Write `tasks.md` as the eleven task titles with checkboxes. Follow `.specify/specs/1760-*` for shape.
- [ ] **Step 3: Add one row to `docs/index.md` section 7 ("Specs")**, after the 10002 row, in the form the 1760 row uses: `| 10003 | [Dependencies and Container](../.specify/specs/10003-dependencies-container/spec.md) - [plan](../.specify/specs/10003-dependencies-container/plan.md) - [tasks](../.specify/specs/10003-dependencies-container/tasks.md) | Draft <date>. Advisories closed inside declared ranges, Node 26.14.0, both images run as the node user, the API image defaults to auth on. |`. No section 4 row, because this task creates no file under `docs/`. Add a `### Spec 10003: dependencies and container` section under the existing `## 2026-12-03` header in `docs/log.md`.
- [ ] **Step 4: Run** `mise exec node@26 -- npm run lint:docs`. Expected: pass.
- [ ] **Step 5: Commit** `docs(specs): add Spec 10003 dependencies and container`.

Upstream lines touched: 0 (the index and log entries are our own).

### Task 2: In-range update (DEP-1)

**Files:**
- Modify: `package-lock.json`

**Interfaces:**
- Produces: a lockfile with axios at 1.20.0 or later, follow-redirects 1.16.2 or later, proxy-addr 2.0.8, undici 7.30.1 or later, `@modelcontextprotocol/sdk` 1.32.2, cross-spawn 7.1.0 or later, `@nestjs/platform-express` 11.2.12, handlebars 4.7.10 or later. `express` stays 5.2.1, because `@nestjs/platform-express` 11.2.12 depends on exactly that version.

A scratch run of `npm audit fix --package-lock-only` on 2026-12-03 (npm 11.21.3) took the count from 67 to 39 and changed no line of `package.json`. Treat that as a lead. Measure again here.

- [ ] **Step 1: Record the baseline.** Run both forms and record both, because they disagree before the update: `mise exec node@26 -- npm audit --package-lock-only --json > /tmp/audit-before.json` and the same without `--package-lock-only`. Measured on 2026-12-03 at `86e6c564`: the lockfile form gives critical 3, high 27, moderate 37, total 67; the installed-tree form gives critical 3, high 25, moderate 28, total 56. Also run `(cd apps/mcp && node -e 'require("express")')`. Expected: `Cannot find module 'array-flatten'`, the defect from the register's "Found while fixing".
- [ ] **Step 2: Update.** `mise exec node@26 -- npm audit fix`. It must not pass `--force`. Expected: `git diff --stat` shows only `package-lock.json`.
- [ ] **Step 3: Measure.** Both forms from Step 1 again, into `/tmp/audit-after.json`. Expected: critical 0, and the two forms agree. Record high, moderate and total as measured (a lockfile-only trial on 2026-12-03 left 39: 13 high, 26 moderate). Confirm each version in the Interfaces block with `npm ls <name>`. Then `(cd apps/mcp && node -e 'require("express")')` must exit 0: the trial lockfile gained `node_modules/array-flatten` 1.1.1 and moved that `express` to 4.22.3. If it still fails, stop and report. Do not add a dependency to fix it.
- [ ] **Step 4: Unit box.** Run the baseline. Expected: the counts in Global Constraints or higher, 0 failures.
- [ ] **Step 5: Unit box, everything.** `mise exec node@26 -- npx jest --testPathIgnorePatterns e2e-spec --json --outputFile /tmp/jest-after.json`, in the background (about 10 minutes). Run it once before Step 2 as well, into `/tmp/jest-before.json`. Expected: the same pass and fail sets before and after. `test:core` does not run the plugin suites, the feature plugins or `apps/cli`, and a plan 2 change broke a plugin test that only this run showed.
- [ ] **Step 6: Live box (the shared live check).** Build and start, then poll `/health` the way `ci.yml`'s docker job does, because the app takes several seconds to answer after `docker run -d` (about 6 s measured).

```bash
docker build -t ever-jobs-api:plan3 .
docker run -d --name ej3 -p 127.0.0.1:3901:3001 -e ENABLE_API_KEY_AUTH=true -e API_KEYS=k ever-jobs-api:plan3
for i in $(seq 1 45); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' localhost:3901/health)" = 200 ] && break; sleep 2
done
```

Pass when all three hold: the loop ends on 200 within 90 s; `curl -s -o /dev/null -w '%{http_code}' -X POST localhost:3901/api/jobs/search -H 'content-type: application/json' -d '{}'` prints `403`; the same request with `-H 'x-api-key: k' -d '{"resultsWanted":"x"}'` prints `400`. Then `docker rm -f ej3`. The container has no `--rm`, so a later task can read `docker logs ej3` after `docker stop ej3`.
- [ ] **Step 7: Perf box.** n/a. No code path changes. `test:core` wall time (231 s at baseline) is recorded for information only.
- [ ] **Step 8: Add the deviations row.**

```markdown
| `package-lock.json` resolves the versions upstream last locked | Regenerated on <date> with `npm audit fix` inside the declared ranges (Spec 10003). `package.json` ranges are unchanged | <date> | ADAPT. Never apply an upstream lockfile hunk. Take upstream's `package.json` change by hand, check out upstream's `package-lock.json` whole, run `npm install`, then compare `npm audit` counts with the last entry in `docs/log.md`. Upstream pull request 161 is handled this way | `package-lock.json`, `.specify/specs/10003-dependencies-container/spec.md` |
```

- [ ] **Step 9: Commit** `fix(deps): update vulnerable packages inside their declared ranges`, with the before and after counts in the body.

Upstream lines touched: `package-lock.json` only (generated; about 400 lines shorter in the scratch run).

### Task 3: Raise the override pins, one commit each (DEP-2)

**Files:**
- Modify: `package.json` (`overrides` block, lines 108 to 169), `package-lock.json`

Every exact pin below came from upstream commit `f7e32d26` (2026-06-26, "fix all critical & high Dependabot alerts"). Each forced a patched version of a transitive package at the time. Each has since fallen behind a newer advisory. The register names three. The audit shows three more.

| Order | Edit in `overrides` | What the pin protects | Why this value |
| --- | --- | --- | --- |
| a | `"multer": "2.2.0"` to `"2.5.0"` | Forces a patched multer under `@nestjs/platform-express` | 11.2.12 depends on exactly 2.5.0, so the pin stops downgrading it. No route uses file upload |
| b | `"ws": "8.21.0"` to `"8.23.1"` under `openai` and `@nestjs/graphql` (2 lines) | `@nestjs/graphql` 13 depends on exactly 8.20.1 | Fixed in 8.23.0. No GraphQL subscription is configured |
| c | `"body-parser": "1.20.5"` to `"1.20.9"` under `express` and `@nestjs/platform-express` (2 lines) | Was a patched 1.x for Express 4. It now holds Express 5 and the MCP app's Express 4 on 1.x | Patch step on the line the API runs today. Dropping the pin would move the API to 2.x and is not planned |
| d | `"qs": "6.15.2"` to `"6.17.1"` | Patched qs under body-parser 1.x, express 4 and superagent | Fixed after 6.16.0 |
| e | `"undici": "6.27.0"` to `"6.29.1"` under `testcontainers` | Test-only undici 6 | Fixed after 6.29.0 |
| f | `"js-yaml": "^4.3.0"` to `"^4.3.2"` under `@nestjs/swagger` and `cosmiconfig` (2 lines) | Keeps both on js-yaml 4 | The lock is stuck at 4.3.0. Fixed in 4.3.2 |

- [ ] **Step 1: For each row in order,** make the edit, then run `mise exec node@26 -- npm install` and `mise exec node@26 -- npm update <package>`. A scratch run showed that a pin edit alone leaves stale nested entries.
- [ ] **Step 2: Check the tree.** `mise exec node@26 -- npm ls <package>`. Expected: exit 0, no line containing `invalid`, and every listed version at or above the new value on its major line. For row c, `@apollo/server`'s own `body-parser` must read 2.4.0 or later.
- [ ] **Step 3: Measure.** `npm audit --json` counts before and after the row. Expected: the package no longer appears in `vulnerabilities`. Record the totals.
- [ ] **Step 4: Unit box.** Run the baseline. For row e also run `npx jest --testPathPatterns 'packages/plugins/store-' --testPathIgnorePatterns e2e-spec`. After row f, repeat Task 2 Step 5's full run once and compare it with Task 2's "after" file.
- [ ] **Step 5: Live box (rows a, c and d; "n/a, not in the runtime path" for b, e and f after confirming with `npm ls --omit=dev <package>`).** Rebuild and run the side image as in Task 2 Step 6. Pass when the three status codes match, and when a 2 MB JSON body (`head -c 2000000 /dev/zero | tr '\0' 'a'` wrapped in `{"q":"..."}`) returns the same status code as it did before the row. Record that code.
- [ ] **Step 6: Perf box.** n/a. No request path changes shape.
- [ ] **Step 7: Deviations row.** Add it with commit a and extend the `Ours` cell with each later commit.

```markdown
| `overrides` pins `multer` 2.2.0, `ws` 8.21.0, `body-parser` 1.20.5, `qs` 6.15.2, `testcontainers` > `undici` 6.27.0 and `js-yaml` `^4.3.0` | `multer` 2.5.0, `ws` 8.23.1, `body-parser` 1.20.9, `qs` 6.17.1, `undici` 6.29.1, `js-yaml` `^4.3.2` (Spec 10003) | <date> | ADAPT. Keep the higher of the two values for each pin. If upstream removes a pin, remove ours only when `npm audit` stays clean for that package | `package.json` `overrides` |
```

- [ ] **Step 8: Commit each row alone:** `fix(deps): raise the <package> override to <version>`.
- [ ] **Step 9: Record the accepted residue.** After row f, write the remaining `npm audit` entries into `docs/log.md` under the Spec 10003 section, each with its advisory ID, as accepted until its major upgrade. The scratch run left 28 (5 high, 23 moderate). Expected members, to be confirmed by the measurement: the `@graphql-tools` chain under `@nestjs/graphql` 13 (GHSA-7mx3-vvmw-hjmv, GHSA-c4qx-w738-7hr3; needs `@nestjs/graphql` 14 and NestJS 12), `zod` 3 (GHSA-mrhx-c7xc-m3w5; needs 4), and development tooling only: `nx` 19 (GHSA-g2r8-wvmj-jf5w, GHSA-w2vw-w76x-qr89, GHSA-w3vv-58gj-gw77, GHSA-hrvq-x7jp-36xv), `minimatch` and `glob` under nx, the Nest CLI and Jest (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4, GHSA-qxr8-q827-836c). Commit `docs(log): record the advisories accepted after Spec 10003`.

Upstream lines touched: 9 in `package.json`, plus the generated lockfile.

### Task 4: Node 26.14.0 (FND-4)

**Files:**
- Modify: `Dockerfile:2,7,18,24,57`, `.deploy/mcp/Dockerfile:5,17`, `.github/workflows/ci.yml` (8 lines, found by `grep`, because plan 1 Task 4 inserts lines above some of them)

- [ ] **Step 1: Replace `26.12.1` with `26.14.0`** in the three files. Before the edit `grep -c 'node-version: 26.12.1' .github/workflows/ci.yml` prints `7` and `grep -c '26\.12\.1' .github/workflows/ci.yml` prints `8` (the eighth is the matrix form `node-version: [26.12.1]`). After it, `grep -rn '26\.12\.1' Dockerfile .deploy .github` prints nothing, `grep -c 'node-version: 26.14.0' .github/workflows/ci.yml` prints `7` and `grep -c '26\.14\.0' .github/workflows/ci.yml` prints `8`. Do not touch the `NODE_OPTIONS` line plan 1 added to the build job.
- [ ] **Step 2: Unit box.** `cat .node-version` prints `26.14.0` (plan 1), so the baseline already ran on this version. Run `mise exec node@26 -- npm run test:scripts` only: `scripts/__tests__/ci-workflow.spec.ts` reads `ci.yml`.
- [ ] **Step 3: Live box.** Rebuild the side image. Pass when the build log shows `gyp info ok` for `better-sqlite3` with no `gyp http GET` line, `docker run --rm ever-jobs-api:plan3 node -v` prints `v26.14.0`, and Task 2 Step 6 passes.
- [ ] **Step 4: Perf box.** n/a. A patch-level runtime bump inside one LTS line.
- [ ] **Step 5: Deviations row.**

```markdown
| Node 26.12.1 in `Dockerfile`, `.deploy/mcp/Dockerfile` and `ci.yml` | 26.14.0, the same as `.node-version` (Spec 10003; 26.13.1 was a security release) | <date> | ADOPT an upstream bump to a newer 26.x and move `.node-version` with it. ADAPT a bump to an older one | `.node-version`, `Dockerfile` |
```

- [ ] **Step 6: Commit** `chore(docker): move Node to 26.14.0`. The `ci.yml` part is unverified until a push to `origin` runs CI.

Upstream lines touched: 5 in `Dockerfile`, 2 in `.deploy/mcp/Dockerfile`, 8 in `ci.yml`.

### Task 5: API image runs as `node`, under tini, without dev dependencies (DEP-4)

**Files:**
- Modify: `Dockerfile:54-73,118`

`docker-compose.dev.yml` builds `target: builder` because that stage has dev dependencies, and Task 10 runs `npm run start:dev` there, which needs `nx` and `@nestjs/cli`. So the prune runs in a new stage between the two, and the builder stage keeps every dependency.

What must be writable was checked. The only file write under `apps/api/src` and `packages/common/src` is `fs.mkdirSync` for the SQLite store's directory (`apps/api/src/jobs/store-bootstrap.factory.ts:330`), used only when `EVER_JOBS_STORE=sqlite`. Nothing writes `/app/logs`. The workspace stack mounts a volume at `/app/data`.

- [ ] **Step 1: Record the baseline.** `docker image ls ever-jobs-api:plan3` and `docker run --rm ever-jobs-api:plan3 sh -c 'id -u; du -sm node_modules'`. Expected near: 1.29 GB, `0`, 762.
- [ ] **Step 2: Save the unpruned resolve list.** Run the probe in Step 4 against the current image and keep its output as `/tmp/missing-before.txt`.
- [ ] **Step 3: Edit the Dockerfile.** Six changes. After `RUN npx nest build` add a stage `FROM builder AS pruned` with one line, `RUN npm prune --omit=dev`. In the runtime stage change `COPY --from=builder /app/node_modules ./node_modules` to `COPY --from=pruned /app/node_modules ./node_modules`, and leave the `package*.json` and `dist` copies on `builder`. Change the `apk add` line to `curl openssl tini`. Replace `RUN mkdir -p /app/logs` with `RUN mkdir -p /app/logs /app/data && chown node:node /app/logs /app/data`. After it add `USER node`. Before `CMD` add `ENTRYPOINT ["/sbin/tini", "--"]`. `CMD ["node", "dist/apps/api/main.js"]` stays. Copied files stay owned by root so the process cannot rewrite its own code.
- [ ] **Step 4: Live box, lazy imports.** Rebuild, then:

```bash
docker run --rm --entrypoint sh ever-jobs-api:plan3 -c \
  'grep -o "require(\"[^\"./][^\"]*\")" dist/apps/api/main.js | sort -u | cut -d\" -f2 |
   while read m; do node -e "require.resolve(process.argv[1])" "$m" 2>/dev/null || echo "MISSING $m"; done' > /tmp/missing-after.txt
diff /tmp/missing-before.txt /tmp/missing-after.txt
```

Pass when the diff is empty. A module that appears only after the prune is a runtime import that sits in `devDependencies`. Stop and report it. Do not move a dependency in `package.json` under this task.
- [ ] **Step 5: Live box, user and native modules.** Pass when all hold:
  - `docker run --rm ever-jobs-api:plan3 id -u` prints `1000`.
  - `docker run --rm ever-jobs-api:plan3 node -e "const D=require('better-sqlite3');const d=new D('/app/data/t.db');d.exec('create table t(x)');console.log('ok')"` prints `ok`.
  - `docker run --rm ever-jobs-api:plan3 node -e "require('@prisma/client');require('fs').accessSync('node_modules/.prisma/client/index.js');console.log('ok')"` prints `ok`. If the builder's `prisma generate` printed its WARN line before this task too, record that and skip this bullet.
  - `docker run --rm ever-jobs-api:plan3 sh -c 'touch /app/dist/x'` fails with a permission error.
  - Task 2 Step 6 passes up to its `docker rm -f ej3`. Instead of that line, run `time docker stop ej3`, which returns in under 10 s, then `docker logs ej3 2>&1 | grep -E 'Drain complete|Drain timeout'`, which prints one line (`apps/api/src/shutdown/shutdown-drain.service.ts:206,210`; tini forwards SIGTERM). Then `docker rm ej3`.
  - `docker build --target builder -t ever-jobs-api:plan3-builder .` then `docker run --rm ever-jobs-api:plan3-builder sh -c 'ls node_modules/.bin/nx node_modules/.bin/nest'` lists both. The dev compose target keeps its dev dependencies.
- [ ] **Step 6: Unit box.** n/a. The Dockerfile has no unit under test. The baseline is unaffected and is not rerun.
- [ ] **Step 7: Perf box.** Metric: image size and `node_modules` size. Probe: the two commands in Step 1. Baseline: Step 1's numbers. Fails when the image is not smaller than the baseline or `node_modules` is not smaller than 762 MB. Record both new numbers in the commit body.
- [ ] **Step 8: Deviations row.**

```markdown
| The API image runs as root, with node as PID 1, and carries dev dependencies | `USER node`, `ENTRYPOINT` tini, `npm prune --omit=dev` in a `pruned` stage the runtime copies `node_modules` from (the `builder` stage keeps dev dependencies for `docker-compose.dev.yml`), `/app/data` and `/app/logs` owned by `node` (Spec 10003) | <date> | ADAPT. Keep these lines on any port that touches the last two stages. A new upstream step that writes outside `/app/data` and `/app/logs` needs a `chown` | `Dockerfile` |
```

- [ ] **Step 9: Commit** `fix(docker): run the API image as node under tini without dev dependencies`.

Upstream lines touched: 3 changed and 4 added in `Dockerfile`.

### Task 6: API image defaults closed (DEP-5)

**Files:**
- Modify: `Dockerfile:75-110`, `.env.example` (append one block), `docker-compose.yml:20`

**Depends on plan 2 Task 3.** The app reads an unset or empty `ENABLE_API_KEY_AUTH` as off (`parseBool(val, false)` at `apps/api/src/config/configuration.ts:33-35` and `:56`), so the image must set an explicit `true`. With auth on and no keys, today's guard admits every request (SEC-2). Only after plan 2 Task 3 does such a run log an error line at boot and answer 503 on every non-probe request. So this task lands after plan 2 Task 3, and its live box is written for that order. `CORS_ORIGINS` cannot be closed from the environment, because an empty value means `*` (`configuration.ts:302`). Its line is deleted and the behaviour is plan 2's (SEC-12).

`/health` is a probe route and needs no key. The docker job in `ci.yml` runs the image with no environment and checks only `/health` (the `docker run` near line 470), so it keeps passing. `ci.yml` is not edited here.

| `ENV` line in `Dockerfile` | Action | Result for an unconfigured run |
| --- | --- | --- |
| `NODE_ENV`, `PORT` | keep | unchanged |
| `ENABLE_CACHE=false` | keep, with its comment | unchanged. It repeats the app default, but `scripts/__tests__/shipped-defaults.spec.ts:64-65` fails when the Dockerfile has no `ENABLE_CACHE` line |
| `ENABLE_API_KEY_AUTH=false` | flip to `true` | boot logs an error line, every `/api` request answers 503, `/health` answers 200 (with plan 2 Task 3) |
| `RATE_LIMIT_ENABLED=false` | flip to `true` | 100 requests per hour per key or IP |
| `ENABLE_SWAGGER=true` | flip to `false`, and add `ENV ENABLE_SCALAR=false` on the next line | no `/swg`, no `/docs` |
| `API_KEYS=""`, `API_KEY_HEADER_NAME`, `RATE_LIMIT_REQUESTS`, `RATE_LIMIT_TIMEFRAME`, `CACHE_EXPIRY`, `LOG_LEVEL`, `CORS_ORIGINS`, the five `DEFAULT_*`, `SWAGGER_PATH` | delete with their comments | unchanged. Each repeats the default in `configuration.ts`, except `SWAGGER_PATH`, which moves from `api/docs` to the app default `swg` |

- [ ] **Step 1: Edit the Dockerfile** per the table. The `ENTRYPOINT` from Task 5 stays `["/sbin/tini", "--"]`. No script is added. The node base image already ships `/usr/local/bin/docker-entrypoint.sh` as its own `ENTRYPOINT`, and Task 5 replaced that with tini.
- [ ] **Step 2: Edit `docker-compose.yml:20`** to `${ENABLE_API_KEY_AUTH:-true}`. Leave the CORS and Swagger defaults there. It is the local-run file and already defaults rate limiting to on (line 25). Its `API_KEYS` stays `${API_KEYS:-}`, so a run with no key gets the 503 behaviour, not an open API.
- [ ] **Step 3: Append one block to the end of `.env.example`.** Do not edit the lines above it. A later assignment wins in dotenv and in a Compose `env_file`. Confirm with `mise exec node@26 -- node -e "console.log(require('dotenv').parse('A=1\nA=2').A)"`, expected `2`. If it prints `1`, stop and report. The variables, names and defaults come from the Contracts table in `.specify/specs/10002-security-correctness/spec.md`. Plan 2 has landed, so every line works today. Line 132's `=any` is a comment, so the set line is the only assignment.

```dotenv
# ── Fork settings (Spec 10003) ───────────
# These override the lines above: a later assignment wins.
# With auth on and API_KEYS empty, every /api request answers 503 (Spec 10002).
ENABLE_API_KEY_AUTH=true
RATE_LIMIT_ENABLED=true
EVER_JOBS_CRAWL_CALLER_OVERRIDES=stricter          # any | stricter | none
# EVER_JOBS_HTTP_MAX_RESPONSE_BYTES=67108864       # 0 is no cap
# EVER_JOBS_MAX_CONCURRENT_SEARCHES=8              # 0 is no limit
# EVER_JOBS_GRAPHQL_MAX_SEARCHES_PER_OPERATION=5   # 0 is no cap
# EVER_JOBS_PUBLIC_DOCS=false                      # true opens the docs with auth on
# MCP server, HTTP mode
# MCP_HTTP_TOKEN=                                  # required off loopback. A secret: pass it at run time, never commit it
# MCP_HTTP_HOST=127.0.0.1                          # the MCP image sets 0.0.0.0
# MCP_ALLOWED_HOSTS=localhost,127.0.0.1,[::1]
# MCP_ALLOWED_ORIGINS=                             # exact origins a browser client may send
```

- [ ] **Step 4: Live box, side image.** Rebuild. Start each run as in Task 2 Step 6 with the environment named, poll `/health` to 200, and end with `docker rm -f ej3`. Pass when all hold:
  - No environment: a search POST with no key prints `503`, and `docker logs ej3` holds `API key auth: ENABLED but API_KEYS is empty`.
  - `-e API_KEYS=k`: a search POST with no key prints `403`. `curl -s -o /dev/null -w '%{http_code}' -H 'x-api-key: k' localhost:3901/swg` and `/docs` both print `404`, and the same two requests with no key print `403`: the docs gate (`apps/api/src/auth/docs-gate.ts`) answers for the configured docs paths before it matters whether a page is mounted, so only a keyed request shows the pages are off. The boot log reads `API key auth: ENABLED (1 keys)` and `Rate limiting: ENABLED`.
  - `-e ENABLE_API_KEY_AUTH=false`: a search POST with no key and `-d '{"resultsWanted":"x"}'` prints `400`, and the boot log reads `API key auth: disabled`.
- [ ] **Step 5: Live box, workspace stack.** The workspace's `docker-compose.yml` (in the repo's parent folder) loads `jobs.env` through `env_file` and sets only `PORT`, `API_KEYS` and `REDIS_URL` under `environment`. Do not add settings to that `environment` block: the owner wants them in `jobs.env`. No agent can read `jobs.env`. Its template, the workspace's `jobs.env.example` (in the repo's parent folder, not under version control), sets these four lines since 2026-12-03, and the owner copied them into `jobs.env` the same day. The running container then reported all four, with `/docs` and `/swg` answering `200` and a keyed route answering `403` without a key. The lines are:
  - `ENABLE_API_KEY_AUTH=true`. The stack always passes `API_KEYS`, so it runs closed.
  - `RATE_LIMIT_ENABLED=false`. The image now allows 100 requests per hour. The stack is bound to `127.0.0.1` and one Hust sync may send more than that.
  - `ENABLE_SWAGGER=true` and `ENABLE_SCALAR=true`. The image now turns both off, and the workspace compose header promises `/docs` and `/swg`. After plan 2 Task 13 they need the key.

  The stack was down on 2026-12-03 and the owner starts it himself, and `jobs-api` depends on `redis`, so the command below starts both. Ask the owner before running it, or hand him the step.

  Then, from the workspace folder (the repo's parent): `docker compose up -d --build jobs-api`. Pass when all hold:
  - `docker compose ps jobs-api` shows `healthy`.
  - `docker compose exec jobs-api id -u` prints `1000`.
  - `docker compose exec jobs-api sh -c 'touch /app/data/.w && rm /app/data/.w'` exits 0. If it fails, the `jobs-data` volume predates the `node` user. Fix it once with `docker compose run --rm --user root --entrypoint chown jobs-api -R node:node /app/data` and repeat the check.
  - `docker compose exec jobs-api sh -c 'wget -q -O /dev/null --header "x-api-key: $API_KEYS" http://127.0.0.1:3001/docs && echo ok'` prints `ok`. This reads the key inside the container, so no agent reads the workspace `.env`. If the image has no `wget`, use `node -e` with `fetch` and the same header.
  - A request with no key to `http://127.0.0.1:3001/api/sources/health` answers `403`. Use that path: `/api/sources` itself has no route and answers `404`. A `200` means `jobs.env` lacks `ENABLE_API_KEY_AUTH=true`.
  - `docker compose exec jobs-api sh -c 'echo "$RATE_LIMIT_ENABLED $ENABLE_SWAGGER $ENABLE_SCALAR"'` prints `false true true`. These three are not secrets. Any other output names the line `jobs.env` lacks. Tell the owner which, and do not work around it in the compose file.

  One Hust keyword sync from the Hust UI is the owner's check that the two apps still talk. Report it as not run if no one is at the keyboard.
- [ ] **Step 6: Unit box.** `mise exec node@26 -- npm run test:scripts`. Expected: pass. `shipped-defaults.spec.ts` reads the Dockerfile's `ENV` lines and both compose files' defaults. Plan 2 Task 3's guard tests cover the empty key list. Perf box: n/a.
- [ ] **Step 7: Deviations rows.**

```markdown
| The API image defaults to auth off, rate limit off and docs on, and repeats 14 app defaults as `ENV` | The image sets `ENABLE_API_KEY_AUTH=true`, `RATE_LIMIT_ENABLED=true`, `ENABLE_SWAGGER=false` and `ENABLE_SCALAR=false`, and keeps only `NODE_ENV`, `PORT` and `ENABLE_CACHE=false` besides. With no `API_KEYS`, every `/api` request answers 503 (Spec 10002). `docker-compose.yml` defaults auth to on (Spec 10003) | <date> | ADAPT. A new upstream `ENV` default is added only if it differs from the app default and does not open a route. Never restore `ENABLE_API_KEY_AUTH=false` | `Dockerfile`, `docker-compose.yml` |
| `.env.example` ends with upstream's last section | One `Fork settings` block at the end holds every fork-only variable and overrides the lines above it | <date> | ADOPT upstream changes above the block. Keep the block last | `.env.example` |
```

- [ ] **Step 8: Commit** `fix(docker): default the API image to auth on, rate limiting on and docs off`.

Upstream lines touched: about 28 deleted, 3 changed and 1 added in `Dockerfile`, 1 in `docker-compose.yml`, 0 in `.env.example` (16 appended).

### Task 7: MCP image installs from the lockfile and runs as `node` (DEP-6)

**Files:**
- Modify: `.deploy/mcp/Dockerfile:6-29`

A scratch run showed that `npm ci --workspace @ever-jobs/mcp --include-workspace-root=false --ignore-scripts` succeeds with only the root `package.json`, the root `package-lock.json` and `apps/mcp/package.json` present. It installs 174 packages into the root `node_modules` (81 MB) and a small `apps/mcp/node_modules`. The root `overrides` apply. The server's HTTP mode has no authentication (SEC-3). That is plan 2 Task 4, and this task does not alter `MCP_TRANSPORT`.

This task follows plan 2 Task 4, which binds the server to `MCP_HTTP_HOST` (default `127.0.0.1`) and requires `MCP_HTTP_TOKEN` off loopback. Inside a container a loopback bind is unreachable through a published port, so the image sets `MCP_HTTP_HOST=0.0.0.0`. The token is a secret and is never baked into the image. It is supplied at run time. Neither `docker-compose.yml` nor the workspace stack runs the MCP image.

The owner decided on 2026-12-03 that the fork publishes this image and deploys it from `home-cluster` (`docs/upstream-review/deviations.md`). So `.deploy/k8s/k8s-manifest.prod.yaml` is not edited: nothing applies it, upstream included (`deploy-do-prod.yml` says so in its header), and a script test reads it. The deployment that runs the image sets `MCP_HTTP_TOKEN` from a secret and `MCP_ALLOWED_HOSTS` to its own Service names. The default of `localhost,127.0.0.1,[::1]` refuses a request addressed to a Service name.

- [ ] **Step 1: Record the baseline.** `docker build -f .deploy/mcp/Dockerfile -t ever-jobs-mcp:before .` then `docker image ls ever-jobs-mcp:before` and `docker run --rm ever-jobs-mcp:before sh -c 'id -u; node -p "require(\"express/package.json\").version"'`.
- [ ] **Step 2: Edit the builder.** Copy `package.json` and `package-lock.json` to `/app` and `apps/mcp/package.json` to `/app/apps/mcp`. Replace `npm install --no-audit --no-fund` with the `npm ci` command above, run from `/app`. Build as before.
- [ ] **Step 3: Edit the runtime stage.** Run `npm prune --omit=dev --workspace @ever-jobs/mcp --include-workspace-root=false` at the end of the builder. Copy `/app/node_modules` to `/app/node_modules` as well as the three existing copies. Add `tini` to the `apk add` line, `MCP_HTTP_HOST=0.0.0.0` to the `ENV` block with the comment `# MCP_HTTP_TOKEN comes at run time as a secret. Never set it here.`, `USER node` before `EXPOSE`, and `ENTRYPOINT ["/sbin/tini", "--"]` before `CMD`.
- [ ] **Step 4: Unit box.** `mise exec node@26 -- npx jest --testPathPatterns 'apps/mcp/' --testPathIgnorePatterns e2e-spec`. Expected: 135 or more pass.
- [ ] **Step 5: Live box.** Build as `ever-jobs-mcp:plan3` and run with `-d --name ej3mcp -p 127.0.0.1:3902:3002 -e MCP_HTTP_TOKEN=t`. Poll `/health` as in Task 2 Step 6. Pass when `/health` answers 200 through the published port, `id -u` prints `1000`, the SDK version printed by `node -p "require('@modelcontextprotocol/sdk/package.json').version"` equals the one in `package-lock.json`, and a `tools/list` request over the HTTP transport with `Authorization: Bearer t` returns six tools. Take the request shape from `apps/mcp/__tests__`. Also check that `docker run --rm ever-jobs-mcp:plan3; echo $?` prints the guard's reason and `1`, because the image binds `0.0.0.0` with no token. Then `docker rm -f ej3mcp`.
- [ ] **Step 6: Perf box.** Metric: image size. Probe: `docker image ls`. Baseline: Step 1. Fails when the new image is larger than the baseline by more than 20 MB (tini and the hoisted tree are the only additions).
- [ ] **Step 7: Deviations row.**

```markdown
| The MCP image runs `npm install` with no lockfile, as root | It runs `npm ci --workspace @ever-jobs/mcp` against the root lockfile, so the root `overrides` apply, then prunes dev dependencies and runs as `node` under tini. It sets `MCP_HTTP_HOST=0.0.0.0`, so a run with no `MCP_HTTP_TOKEN` exits 1 (Spec 10003) | <date> | ADAPT. Keep the lockfile install and the bind host on any port that touches the Dockerfile | `.deploy/mcp/Dockerfile` |
```

- [ ] **Step 8: Commit** `fix(docker): build the MCP image from the lockfile and run it as node`.

Upstream lines touched: about 10 in `.deploy/mcp/Dockerfile`.

### Task 8: `.dockerignore` (DEP-7)

**Files:**
- Modify: `.dockerignore` (append)

- [ ] **Step 1: Record the baseline.** `printf 'FROM scratch\nCOPY . /\n' | docker build --no-cache --progress=plain -t ctx-probe -f - . 2>&1 | grep 'transferring context'`, then `docker image rm ctx-probe`. This sends the same context as the real build in about 25 s, without building the app. Measured on 2026-12-03: 836 MB.
- [ ] **Step 2: Append** `.codegraph`, `.serena`, `.remember`, `.specify`, `.claude`, `.superpowers`, `docs`, `private`. `*.md` is already excluded.
- [ ] **Step 3: Live and perf box.** Repeat Step 1. Fails when the context is not at least 600 MB smaller (`.codegraph` is 467 MB and `.serena` 255 MB today). Task 2 Step 6 still passes on the rebuilt image.
- [ ] **Step 4: Deviations row.**

```markdown
| `.dockerignore` lists build output and editor folders | Adds `.codegraph`, `.serena`, `.remember`, `.specify`, `.claude`, `.superpowers`, `docs` and `private` at the end | <date> | ADAPT. Keep our lines at the end | `.dockerignore` |
```

- [ ] **Step 5: Commit** `chore(docker): keep agent tooling and docs out of the build context`.

Upstream lines touched: 0 changed, 8 appended.

### Task 9: CI token permissions (DEP-8)

**Files:**
- Modify: `.github/workflows/ci.yml` (2 lines added before `jobs:` at line 26)

- [ ] **Step 1: Add** a top-level block `permissions:` with `contents: read`, followed by a blank line, directly above `jobs:`. No job in the file uses `GITHUB_TOKEN`, uploads an artifact or writes a comment (checked with `grep`), so no job needs more.
- [ ] **Step 2: Check the syntax.** `mise exec node@26 -- node -e "const y=require('js-yaml');const d=y.load(require('fs').readFileSync('.github/workflows/ci.yml','utf8'));if(d.permissions.contents!=='read')process.exit(1)"`. Expected: exit 0. If `actionlint` is on the PATH (`command -v actionlint`), run it too.
- [ ] **Step 3: Unit box.** `mise exec node@26 -- npm run test:scripts`. Expected: pass. `ci-workflow.spec.ts` parses the `on:` block and the jobs of `ci.yml`, and a new top-level key sits between them. Live and perf boxes: n/a. Nothing has been pushed to `origin`, so no workflow can run. This edit is unverified until a push to `origin` runs CI. That first run is the live check.
- [ ] **Step 4: Deviations row.**

```markdown
| `ci.yml` has no `permissions` block, so jobs get the repository default token scope | Top-level `permissions: contents: read` (Spec 10003). Unverified until a push to `origin` runs CI | <date> | ADAPT. A new upstream job that needs a write scope gets a job-level `permissions` block, not a wider top-level one | `.github/workflows/ci.yml` |
```

- [ ] **Step 5: Commit** `ci: restrict the workflow token to read access`.

Upstream lines touched: 0 changed, 3 added.

### Task 10: Broken local entry points and `make lint` (DEP-9)

**Files:**
- Modify: `docker-compose.dev.yml:33`, `Makefile:19-20,53`

- [ ] **Step 1: `docker-compose.dev.yml:33`** becomes `command: ["npm", "run", "start:dev"]`. `ts-node-dev` is not a dependency. `start:dev` exists in `package.json:13` (`npx nx run api:start:dev`, which runs `npx nest start api --watch` per `apps/api/project.json:21-26`).
- [ ] **Step 2: `Makefile:53`** becomes `npm run start:dev`. No `start` script exists.
- [ ] **Step 3: `make lint`.** Today it runs `npx eslint` and the repo has no ESLint config. Replace its help text with `## Docs lint and type check (no ESLint config in this repo)` and its recipe with two lines, `npm run lint:docs` and `NODE_OPTIONS=--max-old-space-size=4096 npx tsc --project tsconfig.typecheck.json --noEmit`. These are the two checks CI runs that a lint target can honestly name.
- [ ] **Step 4: Live box.** All hold:
  - `make -n clean-start` prints `npm run start:dev` as its last line, and `make -n lint` prints the two new lines.
  - `mise exec node@26 -- make lint` exits 0.
  - The dev entry point resolves in the builder stage. `docker build --target builder -t ever-jobs-api:plan3-builder .`, then `docker run -d --name ej3dev -p 127.0.0.1:3901:3001 -e ENABLE_API_KEY_AUTH=true -e API_KEYS=k ever-jobs-api:plan3-builder npm run start:dev`. Poll `/health` as in Task 2 Step 6, but up to 180 s, because watch mode compiles first. Pass when it reaches 200 and `docker logs ej3dev` has no `not found` line. Then `docker rm -f ej3dev`. This runs the dev compose's command without compose, so it needs no `.env` and mounts no source.
  - `docker compose -f docker-compose.yml -f docker-compose.dev.yml config` exits 0 and shows the new command. It needs a `.env` to exist, so it is an owner check if none is present.
- [ ] **Step 5: Unit box.** `mise exec node@26 -- npm run test:scripts`. Expected: pass. `shipped-defaults.spec.ts` reads `docker-compose.dev.yml`. Perf box: n/a.
- [ ] **Step 6: Deviations row.**

```markdown
| `docker-compose.dev.yml` runs `ts-node-dev`, `make clean-start` runs `npm run start`, and `make lint` runs ESLint with no config | The first two run `npm run start:dev`. `make lint` runs `npm run lint:docs` and the type check (Spec 10003) | <date> | ADOPT an upstream fix that makes an entry point work, and drop that part of this row | `docker-compose.dev.yml`, `Makefile` |
```

- [ ] **Step 7: Commit** `fix(dev): point the dev compose file and clean-start at start:dev, make lint run real checks`.

Upstream lines touched: 4 changed and 1 added.

### Task 11: `npm run cli` starts

**Files:**
- Modify: `package.json:14` (`scripts.cli`)

The script runs `ts-node` with no `--project`. The repo has no root `tsconfig.json`, so ts-node loads `apps/cli/src/main.ts` as an ES module and `./cli.module` does not resolve. Every other `ts-node` script in `package.json` passes `--project tsconfig.base.json`. Reproduced on 2026-12-03; with the flag added, `--help` exited 0 and the Nest modules constructed. Upstream pull request 127 ("import JobsService dependencies so the CLI boots", open) is a different change and is judged by `upstream-review` when it lands.

- [ ] **Step 1: Reproduce.** `mise exec node@26 -- npm run --silent cli -- --help`. Expected: `Cannot find module ... apps/cli/src/cli.module`, exit 1.
- [ ] **Step 2: Edit.** The script becomes `npx ts-node --project tsconfig.base.json -r tsconfig-paths/register apps/cli/src/main.ts`.
- [ ] **Step 3: Live box.** Step 1's command exits 0 and prints the command list. Never run a search with it: that sends requests to real job sites.
- [ ] **Step 4: Unit and perf boxes.** n/a. One script line. `npx jest --testPathPatterns 'apps/cli/' --testPathIgnorePatterns e2e-spec` still passes.
- [ ] **Step 5: Deviations row.**

```markdown
| `npm run cli` runs `ts-node` with no `--project`, so it fails before any command | The script passes `--project tsconfig.base.json`, as every other `ts-node` script does (Spec 10003) | <date> | ADOPT an upstream fix to the script and drop this row. Upstream pull request 127 changes the CLI's module imports, not this line | `package.json` `scripts.cli` |
```

- [ ] **Step 6: Commit** `fix(cli): pass the tsconfig to ts-node so npm run cli starts`.

Upstream lines touched: 1 changed in `package.json`.

---

## Not in this plan

- **DEP-3.** NestJS 12 with `@nestjs/graphql` 14, and zod 4. Deferred in the register. Task 3 Step 9 records the advisories they leave open.
- **`nx` 19 to 24 and the `minimatch` and `glob` overrides from upstream's Spec 5072.** Development tooling only. Each needs a major. Recorded as accepted in Task 3 Step 9.
- **Dropping the `body-parser` pin** so Express 5 gets the 2.x line it declares. A behaviour change for the API. It belongs with plan 2's SEC-5 work on body-size errors or with DEP-3.
- **An ESLint config.** `make lint` now runs the checks that exist (Task 10). `npm run lint` still runs `nx run-many --target=lint` with no config behind it, as `CLAUDE.md` already warns. Plan 4 defers RULE-6.
- **DEP-10.** npm 11.21.3 (shipped with Node 26.14.0) only warns about install scripts outside the allow list, and the build needs several of them (`better-sqlite3`, Prisma, `@swc/core`). Approve them when an npm release turns the warning into an error. The peer conflict (the GraphQL playground plugin wants `@apollo/server` 4) comes from `@nestjs/apollo` 13 and goes away with DEP-3.
- **Pinning every action to a commit SHA, and the weekly live test (DEP-8).** The third-party action is already pinned by SHA. GitHub workflow lockfiles (GA 2026-10-28) are the simpler route for the first-party ones. Both wait for the first push to `origin`.
- **CORS (`*` with credentials).** Plan 2, SEC-12. This plan only deletes the image line that repeats the app default.
- **The MCP server's open HTTP mode.** Plan 2, SEC-3. Task 7 only sets the image's bind host.
- **`deploy-do-prod.yml`, `docker-build-publish.yml` and `.deploy/k8s/`.** The owner decided on 2026-12-03 that the fork publishes its own images on a version tag and deploys from `home-cluster` (`deviations.md`). Both workflows are already inert in the fork: the publish jobs run only in upstream's repositories and the deploy job needs `DO_ENABLED`. Replacing them with a release workflow is a later spec in the 10000 band. This plan edits none of the three.
- **What the cluster must set.** `API_KEYS` from a secret (without it every `/api` request answers 503), a rate limit that fits one Assay sync (the image allows 100 requests an hour; the sync's count is not measured), and for the MCP image `MCP_HTTP_TOKEN` and `MCP_ALLOWED_HOSTS`. Both `/health` routes answer without a key or token. Spec 10003's Contracts section lists these for the release spec to carry into `home-cluster`.

## Unproven

- No search has run against a live source with the updated axios, follow-redirects or undici. The first real search after Task 2 is the proof.
- The remaining advisory counts. The scratch runs (39 after Task 2, 28 after Task 3) used `--package-lock-only`, and a repeat on 2026-12-03 gave the same two numbers (28 is 5 high and 23 moderate). A real install may resolve differently. The repeat also showed Task 3 Step 1's `npm update` is needed: with the pin edits and `npm install` alone, `body-parser` stayed at 2.3.0 at the root and 1.20.5 under `apps/mcp`.
- That `npm prune --omit=dev` leaves `node_modules/.prisma/client` in place, and that no runtime import sits in `devDependencies`. Task 5 Steps 4 and 5 test both.
- The image size after the prune. Only the baseline (1.29 GB, 762 MB) is measured.
- Whether the workspace `jobs-data` volume is owned by root, and what the owner's `jobs.env` sets. Neither file nor volume was read. Task 6 Step 5 handles the volume either way, and its last three checks fail visibly if `jobs.env` lacks a line.
- How many requests one Hust sync sends. If the owner prefers rate limiting on, 100 per hour may be too low.
- That a later assignment wins in every `.env` loader the repo uses. Task 6 Step 3 checks dotenv. Compose is checked by Step 5 only indirectly.
- Every `ci.yml` edit (Tasks 4 and 9).
- That the MCP `tools/list` call returns six tools from the rebuilt image. The scratch run proved the install, not the build.
- That `nest start --watch` under `nx` comes up in a container with no source mount (Task 10 Step 4). If `nx` stalls on its daemon, retry with `-e NX_DAEMON=false` and record it.

## Review record

- P3-1 applied. Every no-key expectation is 403, and the shared live check (Task 2 Step 6) polls `/health` up to 90 s.
- P3-2 applied. Task 6 has no entrypoint script and changes `ENV` defaults only. It depends on plan 2 Task 3, and `ci.yml` stays unedited.
- P3-3 applied. The prune runs in a `pruned` stage. Task 5 checks the builder keeps `nx` and `nest`, and Task 10 starts `start:dev` in the builder image.
- P3-4 applied. The shutdown check runs without `--rm` and greps `Drain complete|Drain timeout`.
- P3-5 applied. Task 7 sets `MCP_HTTP_HOST` and edits the k8s manifest, and Task 6's fork block lists every variable in plan 2's table, marked by the task that makes it work. Line 132 is a comment, so the `stricter` line is the only assignment, not an override.
- P3-6 applied. Task 6 Step 5 sends the key to `/docs`, calls the stack's auth flag unverified, and lists the owner's `jobs.env` lines.
- P3-7 applied. `make lint` runs the docs lint and the type check (Task 10 Step 3).
- P3-8 applied. Task 4 counts by `grep`: 7 and 8 before, 0 after.
- P3-9 applied. One section 7 row, no section 4 row.
- P3-10 and P3-11 applied in "What changes" and "Decisions, confirmed 2026-12-03".
- 2026-12-03, before execution, checked against `86e6c564`. The workspace folder is the repo's parent, `washplant` (was `dev/ever-co`; the compose project is still `ever-local`). Task 2 records both audit forms and checks that `express` loads under `apps/mcp`. Task 11 is new: the owner put the CLI script fix in this plan. The `PORT` defect from the register was refuted and gets no task.
- 2026-12-03, owner decision. The fork publishes the API and MCP images itself and deploys from `home-cluster`. Task 7 lost its k8s manifest step (it was Step 3a, added by P3-5 below), and "Not in this plan" names the release spec and what the cluster must set.
- 2026-12-03, third pass. Fixed: Task 6 deleted `ENV ENABLE_CACHE=false`, which `shipped-defaults.spec.ts` requires, so the line stays. Tasks 4, 6, 9 and 10 now run `npm run test:scripts`, because two script tests read `ci.yml`, the Dockerfile, both compose files and the k8s manifest.
- 2026-12-03, second pass, each item checked by a run or a read of the code. Fixed: Task 6 Step 4 expected `404` from the docs paths with no key, and the docs gate answers `403` there, so the check now sends the key. Changed: Task 2 Step 5 runs every suite, not the source plugins alone; Task 8 measures the context with a two-line Dockerfile (836 MB today) and also ignores `.superpowers`; Task 6 Step 5 says it starts `redis` and waits for the owner; the `.env.example` block drops its plan 2 task markers. Held as written: the boot and 503 text in Task 6 Step 4 matches `auth-state.ts` and `api-key.guard.ts`; the nine variables match Spec 10002's Contracts table; `/health` skips the key and the rate limit, so the image healthcheck survives `RATE_LIMIT_ENABLED=true`; the MCP `/health` sits outside its guard; `node` is uid 1000 and tini is `/sbin/tini` on `node:26.14.0-alpine`; `apps/mcp` carries its own `typescript`; the line numbers in Tasks 4, 5, 6, 9 and 10; dotenv keeps the later assignment and strips a trailing comment.

## Corrections found when run (2026-12-04)

The task text above is left as written. These statements in it were wrong when the tasks ran:

- **Task 11.** "With the flag added, `--help` exited 0" was never true. Three causes were stacked: the script line; `CliModule` provided `JobsService` without importing `AppConfigModule`, `MetricsModule` and `PluginModule`; and `apps/cli/src/main.ts` turned commander's help exit into exit 1. All three are fixed in `b2ea7068`. Upstream pull request 127 is not a different change: its `cli.module.ts` is what `b2ea7068` carries, byte for byte, and it is still open.
- **Task 6.** "Repeats 14 app defaults" fits no reading. 17 of upstream's 19 runtime `ENV` lines repeat an app default; the commit removed 12 of those repeats plus `SWAGGER_PATH`.
- **Task 8.** The `transferring context` probe cannot measure the build context on a warm builder, because BuildKit reports only the bytes it sends that time. `du` inside a probe image was used instead: 940,496 KB before and 94,724 KB after, about 940 MB to 95 MB.
- **Task 2.** The installed-tree audit baseline of 56 did not hold. Both forms gave 67.
- **Task 2.** A full Jest run takes 30 to 45 minutes (`maxWorkers` 1), not about 10.
- **Task 4.** The build log never shows `gyp info ok`, because `npm ci` hides install-script output. Loading `better-sqlite3` in the image proved the native binding instead.
- **Global Constraints.** Containers published on `127.0.0.1:3901` were replaced, from 23:30 on 2026-12-03, by containers with `--network none` and no published port, probed from inside with `docker exec`. During Task 6 one search with body `{}` and no key, sent to a container with auth off on a normal network, dispatched at least 1,678 sources to real job sites (`docs/log.md`, 2026-12-04).

Work added beyond the eleven tasks:

- The Prisma CLI family held at `@prisma/client`'s version (6.19.3), with `scripts/__tests__/prisma-versions.spec.ts` to keep it there.
- The SQLite path hint: the boot error and the README suggest `/app/data/jobs.db` in the image.
- Task 11 widened to the `CliModule` imports and the two `main.ts` lines.
- Fix wave A: both images' prune fixes, the stale Dockerfile comments and records, and the CLI `--help` exit-code test.
- Fix wave B: `.env.example` comments on their own lines, the boot-time check of the security settings, live e2e specs on opt-in, and `.agents` and `.codex` out of the build context.
- The final fix pass: a blank flag stops the boot, the dev compose file requires a key, and the records match what landed.
