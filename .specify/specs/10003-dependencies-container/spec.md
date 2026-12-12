# Spec 10003 — Dependencies and container

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10003 |
| Status       | done |
| Area         | Dependencies, Docker images, CI, local entry points |
| Last updated | 2026-12-04 |

## 1. Problem

Findings from the [audit register](../../../docs/plans/completed/2026-12-03-audit-findings.md):

- **FND-4.** The pinned Node 26.12.1 misses the 26.13.1 security release. The latest 26.x is 26.14.0.
- **DEP-1** (high). `npm audit` on the lockfile reports 67 advisories: 3 critical, 27 high, 37 moderate. An update inside the declared ranges closes many of them.
- **DEP-2** (high). The repo's own `overrides` pin six flagged versions: `multer`, `ws`, `body-parser`, `qs`, `undici` under `testcontainers`, and `js-yaml`. An in-range update cannot move them.
- **DEP-4** (medium). The API image runs as root and carries dev dependencies. `node_modules` is 762 MB and the image is 1.29 GB.
- **DEP-5** (medium). The image, `.env.example` and `docker-compose.yml` default to auth off, CORS `*` and Swagger on. The image and `.env.example` default rate limiting off; `docker-compose.yml` defaults it on.
- **DEP-6** (medium). The MCP image installs with `npm install` and no lockfile, so its versions float and the root `overrides` do not apply.
- **DEP-7** (low). `.dockerignore` does not exclude `.codegraph`, `.serena`, `.remember`, `.specify` or `.claude`, about 700 MB of build context.
- **DEP-8** (low). `ci.yml` has no `permissions:` block.
- **DEP-9** (low). Local entry points are broken: `docker-compose.dev.yml` runs `ts-node-dev`, which is not installed, `make clean-start` calls a `start` script that does not exist, and `make lint` runs ESLint with no config.

Two rows from the register's "Found while fixing" section are also in scope:

- `express` under `apps/mcp/node_modules` cannot load on the host, because the lockfile has no `array-flatten` for it. Task 2 checks that the in-range update fixes it.
- `npm run cli` fails before any command runs, because the script gives `ts-node` no `--project`. Task 11.

## 2. Scope

The eleven tasks of [the plan](../../../docs/plans/completed/2026-12-03-plan-3-dependencies-container.md), in landing order:

1. This spec folder.
2. An update of the lockfile inside the declared ranges (DEP-1). `package.json` does not change.
3. Six `overrides` pins raised, one commit each (DEP-2): `multer` 2.5.0, `ws` 8.23.1, `body-parser` 1.20.9, `qs` 6.17.1, `undici` 6.29.1 under `testcontainers`, `js-yaml` `^4.3.2`. The advisories that remain are recorded in `docs/log.md` as accepted.
4. Node 26.14.0 in `Dockerfile`, `.deploy/mcp/Dockerfile` and `ci.yml` (FND-4).
5. The API image runs as the `node` user under tini, and copies `node_modules` from a `pruned` stage with no dev dependencies (DEP-4). The `builder` stage keeps them for `docker-compose.dev.yml`.
6. The API image defaults to auth on, rate limiting on and docs off (DEP-5). `.env.example` gains one fork block at its end, and `docker-compose.yml` defaults auth to on.
7. The MCP image installs with `npm ci` from the root lockfile, prunes dev dependencies and runs as `node` under tini (DEP-6).
8. `.dockerignore` excludes agent tooling and docs (DEP-7).
9. `ci.yml` gets a top-level `permissions: contents: read` (DEP-8).
10. `docker-compose.dev.yml` and `make clean-start` run `npm run start:dev`, and `make lint` runs the docs lint and the type check (DEP-9).
11. `npm run cli` starts. The script passes `--project tsconfig.base.json` to `ts-node`; widened when run to `CliModule` importing `AppConfigModule`, `MetricsModule` and `PluginModule` (upstream pull request 127's change) and to two lines in `apps/cli/src/main.ts` that let commander's help exit end with 0.

`package.json` changes only inside `overrides` and in the one `scripts.cli` line. Every changed upstream file gets a row in `docs/upstream-review/deviations.md`.

## 3. Non-goals

- **DEP-3.** NestJS 12 with `@nestjs/graphql` 14, zod 4, and `nx` 19 to 24. Each is a major upgrade and needs its own spec. Task 3 records the advisories they leave open.
- **DEP-10.** npm 11.21.3 only warns about install scripts outside the allow list, and the build needs several of them. The peer conflict goes away with DEP-3.
- **Pinning every action to a commit SHA, and the weekly live test** (the rest of DEP-8). Both wait for the first push to `origin`.
- **Closing CORS.** `*` with credentials is plan 2's SEC-12. This spec only deletes the image line that repeats the app default.
- Dropping the `body-parser` pin so Express 5 gets the 2.x line. It changes API behaviour.
- An ESLint config. `npm run lint` still checks nothing.
- The MCP server's HTTP guard (plan 2, SEC-3). Task 7 only sets the image's bind host.
- `deploy-do-prod.yml`, `docker-build-publish.yml` and `.deploy/k8s/`. The fork publishes its own images and deploys from `home-cluster`. A release workflow is a later spec.
- An entrypoint script. An empty key list has one behaviour, in the app (Spec 10002).

## 4. Contracts

### API image `ENV` defaults (Task 6)

| `ENV` line in `Dockerfile` | Action | Result for an unconfigured run |
| --- | --- | --- |
| `NODE_ENV`, `PORT` | keep | unchanged |
| `ENABLE_CACHE=false` | keep, with its comment | unchanged. `scripts/__tests__/shipped-defaults.spec.ts` fails when the Dockerfile has no `ENABLE_CACHE` line |
| `ENABLE_API_KEY_AUTH=false` | flip to `true` | boot logs an error line, every `/api` request answers 503, `/health` answers 200 (Spec 10002) |
| `RATE_LIMIT_ENABLED=false` | flip to `true` | 100 requests per hour per key or IP |
| `ENABLE_SWAGGER=true` | flip to `false`, and add `ENV ENABLE_SCALAR=false` on the next line | no `/swg`, no `/docs` |
| `API_KEYS=""`, `API_KEY_HEADER_NAME`, `RATE_LIMIT_REQUESTS`, `RATE_LIMIT_TIMEFRAME`, `CACHE_EXPIRY`, `LOG_LEVEL`, `CORS_ORIGINS`, the five `DEFAULT_*`, `SWAGGER_PATH` | delete with their comments | unchanged. Each repeats the default in `configuration.ts`, except `SWAGGER_PATH`, which moves from `api/docs` to the app default `swg` |

An operator turns each default back with one variable. `docker-compose.yml` defaults `ENABLE_API_KEY_AUTH` to `true` and keeps `API_KEYS` empty by default, so a local run with no key answers 503 and is not open.

### Both images

- The process runs as `node` (uid 1000) with tini as PID 1.
- In the API image only `/app/data` and `/app/logs` are writable under `/app`. A volume mounted at `/app/data` that root owns needs one `chown` to `node:node`.
- The MCP image sets `MCP_HTTP_HOST=0.0.0.0`, so a run with no `MCP_HTTP_TOKEN` exits 1. The token is never set in the image.

### `.env.example` fork block (Task 6)

Appended at the end of the file; a later assignment wins in dotenv and in a Compose `env_file`. The names and defaults come from the Contracts table of [Spec 10002](../10002-security-correctness/spec.md). The lines above it are edited only to move each active line's inline comment onto its own line (§6); upstream's commented-out lines keep theirs.

```dotenv
# ── Fork settings (Spec 10003) ───────────
# These override the lines above: a later assignment wins.
# With auth on and API_KEYS empty, every /api request answers 503 (Spec 10002).
ENABLE_API_KEY_AUTH=true
RATE_LIMIT_ENABLED=true
# any | stricter | none
EVER_JOBS_CRAWL_CALLER_OVERRIDES=stricter
# 0 is no cap
# EVER_JOBS_HTTP_MAX_RESPONSE_BYTES=67108864
# 0 is no limit
# EVER_JOBS_MAX_CONCURRENT_SEARCHES=8
# 0 is no cap
# EVER_JOBS_GRAPHQL_MAX_SEARCHES_PER_OPERATION=5
# true opens the docs with auth on
# EVER_JOBS_PUBLIC_DOCS=false
# MCP server, HTTP mode
# required off loopback. A secret: pass it at run time, never commit it
# MCP_HTTP_TOKEN=
# the MCP image sets 0.0.0.0
# MCP_HTTP_HOST=127.0.0.1
# MCP_ALLOWED_HOSTS=localhost,127.0.0.1,[::1]
# exact origins a browser client may send
# MCP_ALLOWED_ORIGINS=
```

### What a deployment must set

The release spec carries these into `home-cluster`.

| Image | Setting | Why |
| --- | --- | --- |
| API | `API_KEYS`, from a secret | Without it every `/api` request answers 503 |
| API | A rate limit that fits one Assay sync, or `RATE_LIMIT_ENABLED=false` | The image allows 100 requests an hour. The sync's request count is not measured |
| API | `ENABLE_SWAGGER=true` and `ENABLE_SCALAR=true`, if the docs pages are wanted | The image turns both off. With auth on they need the key unless `EVER_JOBS_PUBLIC_DOCS=true` |
| MCP | `MCP_HTTP_TOKEN`, from a secret | The image binds `0.0.0.0`, and the server exits 1 off loopback with no token |
| MCP | `MCP_ALLOWED_HOSTS`, set to the deployment's Service names | The default `localhost,127.0.0.1,[::1]` refuses a request addressed to a Service name |

Both `/health` routes answer without a key or token.

## 5. Test plan

"The baseline" is four checks, and a count may rise and never fall: the type check with 0 errors, `npm run test:scripts` (22 suites, 339 tests), `npm run test:core` (187 suites, 6,582 tests) and Jest on `apps/mcp` (135 tests). No task runs a `*.e2e-spec.ts` or sends a request to a real job site. A live check uses `/health`, a request rejected before a search starts (403, 400 or 503) or a `tools/list` call.

"The shared live check" builds the side image `ever-jobs-api:plan3`, runs it with auth on and one key, and passes when `/health` reaches 200 within 90 s, a search POST with no key answers 403, and a keyed search POST with `{"resultsWanted":"x"}` answers 400.

Tasks 2 to 9 and 11 ran their containers with the port published on `127.0.0.1`. From 23:30 on 2026-12-03 every container ran with `--network none` and no published port and was probed from inside with `docker exec <name> node -e "fetch(...)"`, because one search sent during Task 6 to a container with auth off had reached real job sites (`docs/log.md`, 2026-12-04). Task 10, both fix waves, the final fix pass and the reviews after that hour used that form.

| Task | Unit box | Live box | Perf box |
| --- | --- | --- | --- |
| 1 | `npm run lint:docs` passes | n/a | n/a |
| 2 | The baseline. A full Jest run (end-to-end specs excluded) before and after gives the same pass and fail sets | The shared live check. `npm audit` reports 0 critical and its two forms agree. `require("express")` under `apps/mcp` exits 0 | n/a |
| 3 | The baseline per pin. The store plugins' suites for `undici`. One full Jest run after the last pin | For `multer`, `body-parser` and `qs`: the shared live check, and a 2 MB JSON body answers the same status as before the pin. The package leaves `npm audit` | n/a |
| 4 | `npm run test:scripts` | The build log shows `gyp info ok` for `better-sqlite3` with no download, `node -v` in the image prints `v26.14.0`, and the shared live check passes | n/a |
| 5 | n/a | Every external `require` in the bundle resolves in the pruned image as it did before. `id -u` prints `1000`. `better-sqlite3` writes to `/app/data`. The Prisma client loads. A write under `/app/dist` fails. `docker stop` returns in under 10 s and the log shows the drain line. The `builder` stage still has `nx` and `nest` | The image and `node_modules` are both smaller than 1.29 GB and 762 MB |
| 6 | `npm run test:scripts` (`shipped-defaults.spec.ts` reads the `ENV` lines and both compose files) | No environment: a search POST answers 503 and the log names the empty key list. With a key: no key answers 403, and a keyed request to `/swg` and `/docs` answers 404. With auth off: a bad body answers 400. The workspace stack check is an owner step | n/a |
| 7 | Jest on `apps/mcp`, 135 tests or more | `/health` answers 200 (through a port published on `127.0.0.1` when Task 7 ran), `id -u` prints `1000`, the SDK version equals the lockfile's, a `tools/list` call with the token returns six tools, and a run with no token exits 1 | The image is at most 20 MB larger than before |
| 8 | n/a | The shared live check on the rebuilt image | The build context is at least 600 MB smaller than 836 MB |
| 9 | `npm run test:scripts`. `js-yaml` reads `permissions.contents` as `read` | Verified on 2026-12-04: CI on `origin` passed from the first push | n/a |
| 10 | `npm run test:scripts` | `make -n` prints the new recipes, `make lint` exits 0, and `npm run start:dev` reaches `/health` 200 in the `builder` image within 180 s | n/a |
| 11 | Jest on `apps/cli` still passes | `npm run cli -- --help` exits 0 and prints the command list. No search is run | n/a |

A dependency change's evidence is the `npm audit --json` severity counts before and after, in the commit body. Each task that changes docs runs `npm run lint:docs`.

## 6. Added beyond the eleven tasks

Work added while the plan ran, each item reviewed:

- **Task 11 widened.** See §2 item 11.
- **Prisma CLI version.** Task 2's `npm audit fix` lowered the Prisma CLI family to 6.12.0 while `@prisma/client` stayed at 6.19.3; the lockfile puts the family back at 6.19.3, and `scripts/__tests__/prisma-versions.spec.ts` fails when `prisma`, `@prisma/engines` or `@prisma/config` differs from `@prisma/client`.
- **SQLite path hint.** The `EVER_JOBS_STORE=sqlite` boot error and the README suggest `/app/data/jobs.db` in the Docker image, which the `node` user can write.
- **Prune fixes (fix wave A).** The API image prunes with `npm prune --omit=dev --workspaces=false`, which drops `apps/mcp`'s production packages and five dangling `@ever-jobs/*` links; the MCP image adds `--omit=optional`, which drops `typescript`. `apps/cli/__tests__/help-exit-code.spec.ts` checks that `npm run cli -- --help` exits 0.

Three problems found after Task 11 (fix wave B), each investigated twice before the owner approved the fix on 2026-12-04:

- **`.env.example` comments became values.** 24 active lines carried an inline `# comment`. dotenv strips it, `docker run --env-file` keeps it in every value, and Compose turns `KEY=   # text` into the value `# text`, so on the documented `cp .env.example .env` and `docker compose up -d` path `API_KEYS` held a published string and the stack booted with it as a live key. Every comment now sits on its own line, `scripts/__tests__/env-example.spec.ts` keeps it that way, and the README, FAQ and DEPLOYMENT state the image defaults and how to set a key. The dev compose file publishes on loopback only (`ports: !override`, which needs Docker Compose 2.24.4 or later).
- **A malformed security setting turned the control off.** `parseBool` read `true ` (trailing space), `"true"` or `true # c` as false, `API_KEYS` accepted a pasted comment as a key, and `RATE_LIMIT_TIMEFRAME=0` turned the limit off while the boot line said ENABLED. `apps/api/src/config/env-check.ts` now checks every boolean, the key list and the two rate-limit numbers before the config is built, and stops the boot with one error that names each bad variable and never prints a key.
- **Test entry points ran live scrapes.** `make test`, `npm test` and a plain `npx jest` each matched 267 `*.e2e-spec.ts` files, and the first push to `origin` would run the live CI jobs. Jest now matches e2e specs only with `EVER_JOBS_E2E=1`, `make test` runs `test:core`, and the two live CI jobs run only when the repository variable `EVER_JOBS_LIVE_E2E` is `1`.

The final fix pass (2026-12-04), on the owner's decisions:

- **A blank flag stops the boot.** A flag in `BOOLEAN_ENV_VARS` that is set but blank after trimming is refused like a malformed one, in every environment; before, it read as the app default, so `ENABLE_API_KEY_AUTH=` or `RATE_LIMIT_ENABLED=` turned the control off over the image `ENV` and `ENABLE_SWAGGER=` turned the Swagger page back on (measured in the image). Unset still means the default.
- **The dev compose file needs a key.** `docker-compose.dev.yml` reads `API_KEYS` as `${API_KEYS:?set API_KEYS in .env}` instead of falling back to `dev-api-key-12345`, which is in the repo; `scripts/__tests__/dev-compose.spec.ts` guards that and the loopback bind.
