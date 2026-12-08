# Spec 10032 — `EVER_JOBS_MARKETS` selects the boards a deployment serves

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10032 |
| Status       | done |
| Area         | `packages/models` (`enums/country.enum.ts`), `packages/plugin` (new `config/source-markets.ts`, `config/retired-sources.ts`, discovery), `apps/api` (`config`, `jobs/jobs.service.ts`, the two search caches, `health`), `scripts/__tests__/plugin-registration.spec.ts`, rules and docs |
| Last updated | 2026-12-08 |

Plan 10 Phase 2, decisions M1 to M6 ([plan](../../../docs/plans/completed/2026-12-08-plan-10-markets-and-locations.md)); the owner adopted the design on 2026-12-08 (recorded as Q-161). Line references are **read** at `fcf3dabd7`. Ships in 0.9.0; no version bump here.

## 1. Problem

Every Trommel deployment searches every board. A deployment whose users are in the US gets boards that only list jobs in Germany, Norway or Canada; a deployment elsewhere cannot leave out US-only boards. `EVER_JOBS_DISABLED_SOURCES` is a hand-kept list of ids that goes stale as plugins are added, and Assay selects by `siteCategories`, so it cannot leave out one board without naming every other. Production (2026-12-08): 40% of the 56,719 jobs Assay saw in 30 days were outside the US; the `regional` category Assay has stopped syncing held 69% of those; of the nine non-US-only boards left, canadajobbank and arbeitnow return jobs today. Production already sets `EVER_JOBS_MARKETS=US` (home-cluster, 2026-12-08 15:20 UTC); 0.8.0 does not read it.

## 2. Decisions

### 2.1 The setting

`EVER_JOBS_MARKETS`: comma-separated ISO 3166-1 alpha-2 codes, any case, spaces around commas ignored (`US`, `us, ca`). Unset or blank: every board, today's behaviour. A code that is not an ISO alpha-2 code (checked against `ISO_ALPHA2_TO_ALPHA3`, `packages/common/src/utils/iso3166.ts:13`) stops the boot through `assertEnv`, with the existing message form. Parsed by `parseMarkets`/`readMarkets` in `@ever-jobs/plugin` beside `readDisabledSources`, because discovery runs there; `assertEnv` and `configuration.ts` (`markets: string[] | null`) use the same parser.

### 2.2 Market tags

`SOURCE_MARKETS: Readonly<Partial<Record<Site, SourceMarket>>>` in `packages/plugin/src/config/source-markets.ts`, beside `RETIRED_SOURCES`:

```ts
type SourceMarket =
  | { kind: 'countries'; countries: readonly [Iso2, ...Iso2[]] }
  | { kind: 'global' }
  | { kind: 'request-country'; searchedCountry: (country: Country) => Iso2 | null };
```

A board with no entry counts as global. A request-country board's resolver returns the country it actually searches for a request's `country` (default `USA`, `ScraperInputDto:378`), after the board's own fallback, or `null` when it refuses that country:

| Board | Resolver | Evidence |
| --- | --- | --- |
| indeed | the `apiCountryCode` of `getIndeedDomain`; the bare `www` subdomain (`US_CANADA`, `WORLDWIDE`) is the US | `packages/models/src/enums/country.enum.ts:167-168,198-205` |
| glassdoor | no Glassdoor domain: `null` (the plugin returns `bad_input`, `glassdoor.service.ts:57-63`); domain `com`: US (`MALAYSIA`, `VIETNAM` go to `glassdoor.com`); otherwise the country | `country.enum.ts:129,166` |
| adzuna | a country it serves (`COUNTRY_TO_ADZUNA`), else its `us` fallback | `adzuna.constants.ts:46`, `adzuna.service.ts:199-202` |
| careerjet | a country it serves (`COUNTRY_TO_LOCALE`), else its `en_US` fallback | `careerjet.constants.ts:41`, `careerjet.service.ts:72-73` |

`COUNTRY_ISO2: Readonly<Record<Country, Iso2 | null>>` in `@ever-jobs/models` (`US_CANADA` and `WORLDWIDE` map to `null`) is the building block. `@ever-jobs/plugin` cannot import plugin constants, so the served lists for adzuna and careerjet are written in `source-markets.ts` and a test in `apps/api/__tests__` checks them against `COUNTRY_TO_ADZUNA` and `COUNTRY_TO_LOCALE`.

First tags (plan 10 M6, from the 2026-12-08 board research):

- countries, non-US: reed `GB`, jobsacuk `GB`, arbeitsagentur `DE`, francetravail `FR`, jobtechdev `SE`, navjobs `NO`, canadajobbank `CA`, landingjobs `PT`, arbeitnow `DE`;
- countries `US`: monster, dice, careeronestop, usajobs, snagajob, careerbuilder, simplyhired, talroo, virtualvocations, builtin, simplifyjobs, academiccareers, higheredjobs, ecojobs, conservationjobs, techcareers; ziprecruiter `US`, `CA`;
- request-country: indeed, glassdoor, adzuna, careerjet;
- global (explicit, so the untagged baseline shrinks): every other board of the five categories Assay syncs (job-board, niche, remote, government, freelance) that the research classified. freelancercom is global, and its jobs' country is the client's, not where the work is done (a comment beside its tag says so). Undetermined boards (jooble, undpjobs, devitjobs, greenjobsboard, iosdevjobs) stay global with a comment.

### 2.3 Where the check runs

- **At discovery** (`plugin-discovery.service.ts`): with markets set, a `countries` board none of whose countries is in the markets is not registered, after the retired and disabled checks, and logged once (`Skipping out-of-market plugin: …`). Category and default searches then leave it out with no row, as they do a disabled board (`jobs.service.ts:818-821`).
- **`notRegisteredDetail`** (`retired-sources.ts:43-47`) gains a third branch, `outside EVER_JOBS_MARKETS`, after retired and disabled (the precedence), and the string joins `NAMED_UNREGISTERED_DETAILS`, so `isNamedUnregisteredRow` keeps the row out of the sources that ran, `problemSources` and `sourcesFailed` (`search-completeness.ts:186`). A named out-of-market board gets the Spec 10022 row.
- **Per request** (`jobs.service.ts`, the selection loop at `:824-838`): a registered `request-country` board whose `searchedCountry(input.country ?? USA)` is `null` or outside the markets is left out; when the request named its sources (`effectiveSites.length > 0`, which covers `companyDomain`) it gets a `not_registered` row with the same detail, otherwise nothing. The markets come from `configuration.ts` through `ConfigService`, read once per request, never re-parsed from the environment per site.
- A company board named only by `companyDomain` that discovery skipped behaves as a disabled one does today: its domains are not indexed, so a lone domain is the unresolved-domain 400.
- MCP calls the API over HTTP and the CLI runs `JobsService` with `AppConfigModule`, so both follow the setting. MCP's generated source-id list stays static.

### 2.4 Visibility and caching

- One startup line: `Markets: US (N registered boards outside)`, or nothing when unset.
- `GET /health` gains `markets: string[] | null` (no API key; the list is not sensitive).
- The search cache key (`searchCacheParams` callers, `jobs.controller.ts:785`, `jobs.resolver.ts:136`) includes the markets, so changing the setting needs no flush.

### 2.5 New plugins carry a tag

`scripts/__tests__/plugin-registration.spec.ts` maps each plugin directory to its `Site` (from `site: Site.<KEY>` in its `@SourcePlugin`, or a constant set to `Site.<KEY>` in the same plugin, then the key to its value through `site.enum.ts`) and fails for a plugin with no `SOURCE_MARKETS` entry that is not in the `noMarketTag` list of `scripts/__tests__/fixtures/plugin-rules-baseline.json` (1,902 plugins when this spec landed); `UPDATE_PLUGIN_RULES_BASELINE=1` drops tagged plugins from it, and the list only shrinks. Until plan 10 Phase 3 teaches the scaffolders, a new plugin's tag is added by hand. The tag is a fifth registration place: `.claude/rules/plugins.md`, AGENTS.md §5 and §10, `.claude/agents/plugin-reviewer.md`, `.claude/skills/new-source-plugin/SKILL.md`, `scripts/wire-company-source.ts` and `scripts/wire-company-source-tail.ts` name it; the company scaffolders gain the tag in plan 10 Phase 3.

## 3. Non-goals

A request-level `markets` field; region aliases (`EU`); company-board tags beyond the research (Phase 3); retiring closed boards (Phase 5).

## 4. Deployment

`EVER_JOBS_MARKETS` unset changes nothing. Production's `US` takes effect with 0.9.0: canadajobbank, arbeitnow and the other seven non-US boards stop running, as do indeed, glassdoor, adzuna and careerjet for a request whose country they would not search in the US.

## 5. Contracts

- `JobPostDto` and the search request are unchanged. A response may carry a `per_source` row `{ reason: 'not_registered', detail: 'outside EVER_JOBS_MARKETS' }` for a named source. Assay never reads `per_source` (its session, code read 2026-12-08).
- `GET /health` gains `markets`.
- `@ever-jobs/plugin` exports `SOURCE_MARKETS`, `SourceMarket`, `parseMarkets`, `readMarkets`, `isOutsideMarkets`, `searchesOutsideMarkets`, `MARKETS_ENV_VAR`, `OUTSIDE_MARKETS_DETAIL`; `@ever-jobs/models` exports `Iso2`, `COUNTRY_ISO2`.

## 6. Test plan

Shown failing on `fcf3dabd7` first.

- `packages/plugin/__tests__/source-markets.spec.ts`: parsing (`US`, `us, ca`, blank, unset, an unknown code reported); a `countries` board in or out; an untagged board global; indeed with `USA` in and `UK` out under `US`, `US_CANADA` in under `US` and out under `CA`, `WORLDWIDE` in under `US`; glassdoor with `UK` out and `VIETNAM` in under `US`, `US_CANADA` out under any markets; adzuna with `JAPAN` out under `GB`; careerjet with `JAPAN` in under `JP`; `notRegisteredDetail` precedence and `isNamedUnregisteredRow` for the new detail.
- `packages/plugin/__tests__/plugin-discovery-markets.spec.ts`: with `US`, a `countries: [DE]` board is not registered and is logged; a global board is; unset registers both.
- `apps/api/src/jobs/__tests__/jobs.service.markets.spec.ts`: a named out-of-market board gets one row and no jobs and stays out of `problemSources`; a request-country board named with `UK` under `US` gets the row, selected by category it is left out silently, with `USA` it runs.
- `apps/api/src/config/__tests__/env-check.spec.ts`: an unknown code stops the boot; `US`, `us, ca` and blank boot. `configuration()` exposes `markets`.
- Cache keys: a different `markets` gives a different key (`search-cache-params` suite or the controller's).
- `/health` carries `markets`.
- Drift: the adzuna and careerjet served lists equal the plugins' tables; `COUNTRY_ISO2` agrees with every `getIndeedDomain` code that has one.
- `scripts/__tests__/plugin-registration.spec.ts`: an untagged plugin outside the baseline fails.

## 7. Records

Q-161 in `docs/questions.md`; `.env.example`; `docs/UPGRADE_GUIDE.md` and `docs/API_CHANGELOG.md` (0.9.0, unreleased); `docs/DEPLOYMENT.md` and `docs/PLUGIN_ARCHITECTURE.md` beside `EVER_JOBS_DISABLED_SOURCES`; the README settings table; the rules and skills in §2.5; a deviations row; `docs/index.md`, `docs/log.md`.
