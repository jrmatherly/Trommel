# Spec 10040 — credentials and the browser are checked before a search

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10040 |
| Status       | done |
| Area         | `packages/plugin` (manifest, discovery, config), `apps/api/src/jobs/jobs.service.ts`, `packages/common/src/browser/browser-pool.ts`, the 14 keyed plugins, the browser-fallback plugins |
| Last updated | 2026-12-08 |

Plan 11 Phase 4, decisions G1 and P1 ([plan](../../../docs/plans/completed/2026-12-08-plan-11-after-0-9-0.md); evidence in [findings](../../../docs/plans/completed/2026-12-08-plan-11-findings.md) §2, §3 and §6). Line references are **read** at `b6c2c1e6a`.

## 1. Problem

- **Keys.** Fourteen plugins cannot search without a credential. Without one, each logs a warning at startup and another on every search, then returns nothing, and the search counts it as a source that ran.
- **Browser.** The production image has no Chromium. Every browser fallback tries to launch it, fails, and logs an error, on every search.

## 2. Decisions

### Credentials (G1)

- `IPluginMetadata.credentials?: ReadonlyArray<{ env: string; auth?: string }>`: each credential the plugin reads, by its environment name and, where `ScraperAuthDto` has the site (adzuna, careerjet, exa, jooble, reed, upwork, usajobs), its field in `auth.<site>`.
- **Skip rule:** a plugin is skipped at selection only when **no** declared credential is supplied, by a non-blank environment value or a non-blank `auth.<site>.<field>`. A partial or mixed set runs and reports as it does today (usajobs merges field by field, adzuna takes all or nothing, upwork needs the request's pair). This is plan 11's ruling where G1's wording and its partial-set rule disagree.
- **Where:** in `JobsService`'s site loop, after the market check and before the keyword check.
- **Row:** a `not_registered` row with detail `missing credentials`, only when the request named the site, as the markets row does. The detail joins `NAMED_UNREGISTERED_DETAILS`, so it counts as neither failed nor a problem, and a search naming only that site is not cached (`failedSingleSourceReason`). A category or default selection skips it silently.
- **Startup:** discovery logs one line, `Sources without credentials: <sites>`, for registered plugins that have none in the environment.
- **The 14:** adzuna (`ADZUNA_APP_ID`/`appId`, `ADZUNA_APP_KEY`/`appKey`), arbeitsagentur (`ARBEITSAGENTUR_API_KEY`), careerjet (`CAREERJET_AFFID`/`affId`), exa (`EXA_API_KEY`/`apiKey`), findwork (`FINDWORK_API_KEY`), francetravail and infojobs (`*_CLIENT_ID`, `*_CLIENT_SECRET`), jobtechdev (`JOBTECHDEV_API_KEY`), jooble (`JOOBLE_API_KEY`/`apiKey`), reed (`REED_API_KEY`/`apiKey`), talroo (`TALROO_PUBLISHER_ID`, `TALROO_PUBLISHER_PASS`), upwork (`UPWORK_CLIENT_ID`/`clientId`, `UPWORK_CLIENT_SECRET`/`clientSecret`), usajobs (`USAJOBS_API_KEY`/`apiKey`, `USAJOBS_EMAIL`/`email`), ats-homerun (`HOMERUN_API_KEY`).
- Their constructors' "not set" warnings go, because the startup line replaces them. Their per-search "skipping" warnings go too, because a search no longer reaches them without a credential. A plugin's own handling of a partial set stays.

### Browser (P1)

- `BrowserPool` probes once per process whether Chromium launches. A failed probe warns once and is cached; after it, the pool launches nothing and `acquire` rejects with a `browser_unavailable` error. `EVER_JOBS_BROWSER_*` settings are unchanged.
- The probe checks that Playwright loads and that `chromium.executablePath()` exists. When it does not, one real launch (closed at once) decides, because headless runs may use the separate headless shell, which `executablePath()` does not name (pre-release review). No setting points the pool at another binary, so the check is exact. A failure throws `Browser unavailable: Chromium executable doesn't exist …`, which `classifyScrapeError` already reads as `browser_unavailable`. The probe runs inside the launch promise, so concurrent callers share one probe and one launch.
- `BrowserPool.isBrowserAvailable(): Promise<boolean>` runs or reads the probe. Dice and SimplyHired call it before their browser step and skip that step when it is false, so the step finds nothing and the plugin reports as it does when the step finds nothing. Tesla and tesla-playwright, which launch Chromium themselves, return a `browser_unavailable` diagnostic; kula_ai throws an error its existing catch classifies the same way.
- Wellfound is unchanged: it uses the browser only under the operator's `WELLFOUND_FETCH_MODE=browser` opt-in, where the pool's refusal reports the misconfiguration instead of hiding it (plan ruling).
- `getBrowser` and `getPersistentContext` (the `launchPersistentContext` callers) both go through the probe.

### Contract

No request or response shape changes. The cache rule changes as described above. Assay's end line (`problemSources`, `complete`) is unchanged: a skipped keyed source was never a problem source for a category selection.

## 3. Test plan

Shown failing at `b6c2c1e6a` first:
- a keyed source with no credential is skipped: no scrape, a `missing credentials` row only when named, outside `problemSources`;
- with the key in the environment, it runs; with only `auth.<site>`, it runs; with part of the set, it runs;
- a search naming only that source is not cached; a fan-out that skipped it is;
- discovery logs the startup line;
- the pool launches nothing after a failed probe and warns once;
- Dice, SimplyHired and Wellfound skip their browser step when there is none.

Then `test:core`, the 14 plugins' suites, the browser-pool consumers' suites, the type check and `lint:docs`.

## 4. Records

`docs/API_CHANGELOG.md` `[Unreleased]`, `docs/UPGRADE_GUIDE.md` 0.10.0, a deviations row (the manifest field, the selection skip and the pool probe change upstream code), `docs/index.md`, `docs/log.md`.
