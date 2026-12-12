# Spec 10030 — `LOG_LEVEL` works; the five `DEFAULT_*` settings are removed

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10030 |
| Status       | done |
| Area         | `apps/api` (`main.ts`, `config/configuration.ts`, `config/env-check.ts`, new `config/log-level-config.ts`), `.env.example`, `docker-compose.yml`, docs |
| Last updated | 2026-12-08 |

Closes the settings half of audit row "Plan 3: with auth off, a search that names no site fans out…" ([`docs/plans/completed/2026-12-03-audit-findings.md`](../../../docs/plans/completed/2026-12-03-audit-findings.md)); the fan-out half was closed by [Spec 10014](../10014-search-needs-a-selector/spec.md). The closest precedent is [Spec 10013](../10013-strict-integer-settings/spec.md), which removed the reader-less key `store.maxRows`. Ships in 0.9.0; no version bump here. Line references are **read** at `70ee2556c`.

## 1. Problem

Trommel documents six API settings that nothing reads. An operator who sets them gets no effect and no warning.

| Setting | Config key | Where it is documented as working |
| --- | --- | --- |
| `LOG_LEVEL` | `logLevel` (`configuration.ts:298`) | `.env.example:306-308`, `docker-compose.yml:34`, `docker-compose.dev.yml:19`, `README.md:411`, `docs/FAQ.md:9,25`, `docs/PERFORMANCE_TUNING.md:93-94`, `.deploy/k8s/k8s-manifest.prod.yaml:111` |
| `DEFAULT_SITE_NAMES` | `defaults.siteNames` (`configuration.ts:95-98`) | `.env.example:220-221`, `docker-compose.yml:40`, `docs/FAQ.md:16`, `docs/UPGRADE_GUIDE.md` 0.8.0 (the retired-sources bullet) |
| `DEFAULT_RESULTS_WANTED` | `defaults.resultsWanted` (`:99`) | `.env.example:222-223`, `docker-compose.yml:41`, `docs/FAQ.md:17` |
| `DEFAULT_DISTANCE` | `defaults.distance` (`:100`) | `.env.example:224-225`, `docker-compose.yml:42`, `docs/FAQ.md:18` |
| `DEFAULT_DESCRIPTION_FORMAT` | `defaults.descriptionFormat` (`:101`) | `.env.example:226-227`, `docker-compose.yml:43`, `docs/FAQ.md:19` |
| `DEFAULT_COUNTRY` | `defaults.country` (`:102`) | `.env.example:228-229`, `docker-compose.yml:44`, `docs/FAQ.md:20` |

Read: no file under `apps/` or `packages/` reads `defaults.*` or `logLevel` from the configuration (`git grep` for the keys and for `config.get('defaults` / `'logLevel'`; the only `logLevel` hit outside `configuration.ts` is a local variable in `http-exception.filter.ts:88`). `apps/mcp` and `apps/cli` neither read nor document `LOG_LEVEL` or any `DEFAULT_*` (read).

- **`LOG_LEVEL`:** `main.ts:16` calls `NestFactory.create(AppModule)` with no `logger` option, so Nest prints every level, debug and verbose included, whatever `LOG_LEVEL` says. About 55 files under `apps/` and `packages/` log at debug (read: `logger.debug(`); none logs at verbose.
- **`DEFAULT_*`:** a request's defaults come from `ScraperInputDto`'s constructor (`packages/models/src/dtos/scraper-input.dto.ts:374-379`: `resultsWanted` 15, `distance` 50, `country` USA, `descriptionFormat` markdown), not from these settings. `DEFAULT_SITE_NAMES` has never chosen a fan-out: [Q-OOM-1](../../../docs/questions.md) rejected making it the default selection (it would shrink Assay's corpus by about two orders of magnitude), and since Spec 10014 a search that names no source is a 400.
- **`assertEnv` refuses a bad `DEFAULT_RESULTS_WANTED` or `DEFAULT_DISTANCE`** (`env-check.ts:102-103`, added by Spec 10013), so a setting that does nothing can stop the boot.
- **The helper `parseInt(val, fallback)`** (`configuration.ts:46-50`) shadows the global `parseInt`; its second argument is a fallback, not a radix. The 2026-12-03 audit refuted a "radix bug" reading of it, and a later reviewer misread it the same way. The name invites the mistake.

Production (the home-cluster HelmRelease) sets none of the six (Spec 10013 §4, measured 2026-12-06). `docker-compose.yml` sets all six.

## 2. Decisions

### 2.1 `LOG_LEVEL` filters the API's log levels

`LOG_LEVEL` takes one of `error`, `warn`, `info`, `debug`, `verbose`. Case is ignored and surrounding whitespace trimmed (the rule `EVER_JOBS_EMPTY_SEARCH` and `TRUST_PROXY` use). Each value includes every level above it:

| `LOG_LEVEL` | Nest levels printed |
| --- | --- |
| unset or blank | every level (today's behaviour) |
| `error` | `fatal`, `error` |
| `warn` | `fatal`, `error`, `warn` |
| `info` | `fatal`, `error`, `warn`, `log` |
| `debug` | `fatal`, `error`, `warn`, `log`, `debug` |
| `verbose` | every level |

- **Unset or blank keeps every level**, not `info`, so nothing an operator reads disappears on upgrade: the 0.7.0 and 0.8.0 operations checks read log lines, some at debug (for example the robots.txt fetch timings in `browser-pool.ts`). The old documented default `info` is not applied by default.
- **Where:** a pure exported resolver, `resolveLogLevels(env)` in `apps/api/src/config/log-level-config.ts` (the pattern of `resolveTrustProxy`), returns the level list or `undefined`. `main.ts` passes it as `NestFactory.create(AppModule, { logger })`; `undefined` is the same as passing no option (Nest skips `overrideLogger` when `logger` is nil, read: `@nestjs/core/nest-factory.js:160`).
- **An unknown value stops the boot** through `assertEnv`, in the existing form: `LOG_LEVEL="loud" is not error, warn, info, debug or verbose`. `assertEnv` runs inside the configuration factory, which Nest calls during `NestFactory.create`, so after `main.ts` has read `LOG_LEVEL`. The resolver therefore never throws: an unknown value resolves to `undefined` (every level), so the boot error that follows is printed in full, and the process stops as it does for any other bad setting. `.env` is already in `process.env` when `main.ts` reads it: `ConfigModule.forRoot` loads it synchronously when `config.module.ts` is imported (read: `@nestjs/config/dist/config.module.js:73-103`, before its first `await`).
- **The `logLevel` configuration key is removed.** It is read too late to configure Nest's logger, nothing else reads it, and keeping it would parse the variable twice. `main.ts` uses the resolver directly.
- **Scope is `apps/api`.** The MCP server and the CLI do not read `LOG_LEVEL` and are not changed. Output written with `console.*` rather than Nest's `Logger` is not filtered.

### 2.2 The five `DEFAULT_*` settings are removed, with a boot warning

- The `defaults` configuration block (`configuration.ts:93-103`) is removed.
- `assertEnv` no longer checks `DEFAULT_RESULTS_WANTED` or `DEFAULT_DISTANCE`, so a bad value no longer stops the boot.
- At boot, for each of the five that is set and not blank, `main.ts` logs one warning through the `Bootstrap` logger:

  > DEFAULT_SITE_NAMES has no effect and was removed in 0.9.0 (Spec 10030); remove it. A request sets its own value; see docs/UPGRADE_GUIDE.md

  The value is not printed. A warning, never a refusal: `docker-compose.yml` sets all five today, and the settings never did anything, so stopping a deployment over them gains nothing. `LOG_LEVEL=error` hides the warning, like every other warning.
- Making them work was rejected: request defaults belong to the DTO, which every entry point (REST, GraphQL, MCP, CLI) shares, and `DEFAULT_SITE_NAMES` as a default fan-out was rejected by Q-OOM-1 and superseded by Spec 10014.

### 2.3 The helper is renamed

`parseInt(val, fallback)` in `configuration.ts` becomes `readNumber(val, fallback)`. Behaviour is unchanged.

### 2.4 Shipped files and docs

- `.env.example`: the "Search Defaults" block goes; `LOG_LEVEL` becomes blank with a comment listing the values and saying blank means every level.
- `docker-compose.yml`: the five `DEFAULT_*` lines go; `LOG_LEVEL: ${LOG_LEVEL:-info}` becomes `${LOG_LEVEL:-}`, so a compose deployment upgraded without editing anything keeps every level, as it prints today.
- `docker-compose.dev.yml`: keeps `LOG_LEVEL: debug` (it now means debug; nothing logs at verbose).
- `.deploy/k8s/k8s-manifest.prod.yaml`: keeps `LOG_LEVEL=info`, which now hides debug lines. It is upstream's example manifest, left unedited by owner decision (audit row "the upstream Kubernetes manifest…"); the upgrade guide says what `info` now does.
- `README.md` settings table, `docs/FAQ.md`, `docs/PERFORMANCE_TUNING.md`: say what `LOG_LEVEL` does; the FAQ's "customize default search parameters" answer says to send them in each request.
- `docs/UPGRADE_GUIDE.md`: a `## 0.9.0 (unreleased)` section; the 0.8.0 retired-sources bullet's `DEFAULT_SITE_NAMES` sentences are corrected (a correction, noted in `docs/log.md`); the v0.1.0 table is history and stays.

## 3. Non-goals

- Changing any request default (`ScraperInputDto`), the MCP server or the CLI.
- A JSON or structured log format, per-context levels, or filtering `console.*` output.
- `NODE_ENV` (`environment`), which `/health` reads.
- Removing `checkInt` or changing the other Spec 10013 checks.
- The washplant workspace's `trommel.env.example` (outside this repository; the owner is told).

## 4. Deployment

- A deployment that sets `LOG_LEVEL` to one of the five values now gets that filter; one that sets `info` (the compose default before this change, the k8s example) stops seeing debug lines. One that sets anything else does not boot, with the message above.
- A deployment that sets any `DEFAULT_*` boots and logs one warning per variable. A bad `DEFAULT_RESULTS_WANTED` or `DEFAULT_DISTANCE` no longer stops it.
- Production sets none of the six: no change there.

## 5. Contracts

```ts
// apps/api/src/config/log-level-config.ts
export const LOG_LEVEL_ENV_VAR = 'LOG_LEVEL';
export const LOG_LEVEL_NAMES = ['error', 'warn', 'info', 'debug', 'verbose'] as const;
export function isLogLevelName(value: string): boolean;          // after trim + lower-case
export function resolveLogLevels(env: Env): LogLevel[] | undefined; // never throws

// apps/api/src/config/env-check.ts
export const REMOVED_DEFAULT_SETTINGS: readonly string[];          // the five names
export function warnRemovedSettings(env: Env, logger: { warn(message: string): void }): void;
```

## 6. Test plan

- `apps/api/src/config/__tests__/log-level-config.spec.ts`: unset, `''` and `'  '` give `undefined`; each of the five gives its row of §2.1; ` DEBUG ` gives the debug row; `loud` gives `undefined`; `isLogLevelName` accepts the five in any case and refuses `loud`, `log`, `fatal`.
- `apps/api/src/config/__tests__/env-check.spec.ts`: `LOG_LEVEL` unset, blank and each of the five (any case) boot; `loud` stops the boot with `LOG_LEVEL="loud" is not error, warn, info, debug or verbose`; `DEFAULT_RESULTS_WANTED=abc` and `DEFAULT_DISTANCE=-1` boot; the Spec 10013 table loses its two `DEFAULT_*` rows; `configuration()` has no `defaults` and no `logLevel`; `warnRemovedSettings` warns once for each of the five that is set and not blank, with the message of §2.2, never prints the value, and warns for none on an empty environment or a blank value.
- New tests fail on `70ee2556c` plus the spec commit, then pass. Checks: type check, `npm run test:scripts`, `npm run lint:docs`, `npm run test:core`.
- A local boot of the API (no search sent) with `LOG_LEVEL=warn` and `DEFAULT_COUNTRY=UK` shows the warning and no `log`-level line; with `LOG_LEVEL=loud` it stops with the message.

## 7. Records

- `docs/index.md` row; `docs/log.md` entries (spec, implementation, the 0.8.0 guide correction).
- `docs/plans/completed/2026-12-03-audit-findings.md`: the row is marked fixed (fan-out by Spec 10014, settings by Spec 10030); the refuted `parseInt` row notes the rename.
- `docs/upstream-review/deviations.md`: a row (upstream keeps reader-less `defaults.*` and `logLevel`; ours wires `LOG_LEVEL` and removes the rest).
- `docs/API_CHANGELOG.md`: nothing; no request or response changes.
