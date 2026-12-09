# Plan 12 findings, 2026-12-09

The research behind [plan 12](./completed/2026-12-09-plan-12-after-0-11-0.md). Four read-only passes on 2026-12-09, one per candidate from the 24 h checks (`docs/log.md` run 61) and the 0.11.0 release reviews (runs 55 and 57), at `a3f2b64b3` (0.11.1 release commit). Each report marks what it measured, read in code, or inferred. Live requests: pass 3 only, one GET per robots.txt and the elixirjobs feed, one at a time, with a research User-Agent naming the fork; no search was sent and no keyed API was called. The coordinator re-checked the claims that decide a phase before adopting them (the default of `EVER_JOBS_LOCATION_PREFER_US_STATE` is `true`, `location-parser.ts:405-408`; the next spec number is 10050 and the next question Q-166).

Read with the plan: where a report and the plan differ, the plan holds. Question numbers: the plan gives Q-166 to the plugins that warn and return an empty list (W3) and reserves Q-167 for StartupJobs and Q-168 for elixirjobs, so §3's "retire elixirjobs under Q-166" now reads Q-168. The scratchpad paths in §2 and §4 were session-local and are not kept; the commands that produced each count are described beside it.

Sections: 1 sources that need a company input · 2 plugins' own WARN lines · 3 robots.txt timeouts and elixirjobs · 4 location parser, ICU names and the unlogged `bad_input` row.



---

## 1. R1: `source-jsonld` in keyword fan-outs (plan 12 candidate)

Read-only research at `a3f2b64b3` (develop, 2026-12-09). Tags: **[measured]** = command output this session; **[code]** = read in code; **[inferred]** = my reasoning, not checked by a run. No search request was sent.

### Summary

- `source-jsonld` is `category: 'job-board'` with no `isAts`, no `requiresSearchTerm` and no other manifest flag, and it needs `input.companyUrl`. Without one it logs WARN and returns `new JobResponseDto([])` with no diagnostic, so its row is `empty`, count 0, no detail. That row is neither failed nor a problem source.
- A second plugin has the same shape and the run-61 note missed it: **`source-notion-pages`** (`category: 'company'`) needs `companySlug` or `companyUrl` to be a Notion page id. It warns the same way on every Assay **full** run, because `company` is in Assay's default full categories. That makes **2 plugins** in Assay's categories. jsonld fires on keyword and full runs, notion-pages on full runs only.
- Selection already has the right pattern. Spec 10040's credentials skip (G1) skips silently on a category or default selection and adds a `not_registered` row only when the site was named. A `requires…` manifest flag checked at the same point fits it.
- Assay's sync reads only the end line (`problemSources`, `complete`, `sourcesFailed`). jsonld is not in any of those today, and it would not be under any option below. Assay's sync sees no change; only Trommel's logs and the `perSource` rows change.
- **Recommended default:** option B, a manifest flag (`requiresInput`, any-of `companyUrl`/`companySlug`) checked at selection in the G1 style, set on jsonld and notion-pages. Keep their categories. Also make both plugins return a `bad_input` diagnostic instead of a bare empty, for the named case.

### 1. How source-jsonld is declared and what it does without `companyUrl`

- Manifest: `packages/plugins/source-jsonld/src/jsonld.service.ts:40-46`: `site: Site.JSONLD`, `name: 'JSON-LD'`, `category: 'job-board'`, description only. No `isAts`, `requiresSearchTerm`, `credentials` or `crawl`. **[code]**
- `Site.JSONLD = 'jsonld'` (`packages/models/src/enums/site.enum.ts:63`); market tag `GLOBAL` (`packages/plugin/src/config/source-markets.ts:136`), so it is selected under `EVER_JOBS_MARKETS=US`. **[code]**
- No `companyUrl`: `jsonld.service.ts:51-55` reads `input.companyUrl`, logs `this.logger.warn('No companyUrl provided for JSON-LD scraper')`, and returns `new JobResponseDto([])` with no diagnostic. **[code]**
- The row: `settledDiagnostic` (`apps/api/src/jobs/jobs.service.ts:523-536`) gives `jobs.length > 0 ? … : (diag?.reason ?? 'empty')`, so the row is `{site:'jsonld', count:0, reason:'empty'}` with no detail. **[code]**
- Log level of the row: `empty: 'debug'` (`apps/api/src/jobs/source-log-level.ts:14`). The visible WARN is the plugin's own line; Spec 10045 demotes only plugin `logger.error` and leaves `warn` unchanged (`.specify/specs/10045-scrape-errors-at-debug/spec.md:22`). **[code]**
- Problem/failed status: `NOT_FAILED = {'ok','empty','partial'}` (`apps/api/src/jobs/search-completeness.ts:134`); `problemOfRanSource` (`:213-224`) lists only failed reasons, `partial`, or `count >= resultsWanted`. jsonld is in neither `sourcesFailed` nor `problemSources`. **[code]**
- When `companyUrl` is sent, jsonld fetches it as given; `callerSuppliesFetchTarget` names it (`apps/api/src/jobs/search-input.ts:186-197`), and `jobs.service.ts:1807` mentions it for host gating. **[code]**
- Test baseline: `source-jsonld` and `source-notion-pages` are both in the `noDiagnostic` list of `scripts/__tests__/fixtures/plugin-rules-baseline.json` (their specs never assert on `diagnostics`); notion-pages is also in `noMarketTag`. **[measured]** (python over the baseline JSON)
- Origin: Spec 5022 (`docs/index.md:1826`) added it as a "generic `source-jsonld` aggregator-bucket plugin (category `job-board`)", a last resort for a caller-given careers URL. It was never meant to answer a keyword search. **[code]** / **[inferred]**

### 2. How the API selects plugins for a category search

All in `apps/api/src/jobs/jobs.service.ts`, `runSearch`. **[code]**

1. `:764` `atsSites` = registry plugins with `isAts` (`packages/plugin/src/registry/plugin-registry.service.ts:106-110`).
2. `:767-797` explicit selection (`siteType`, `companyDomain`, ATS-host `companyUrl` fallback, T-3007 400, Spec 10014 "must name sources" 400).
3. `:801-812` base set: the explicit selection; else, with `companySlug`, every `isAts` site; else every registered site minus `isAts`.
4. `:819-832` `siteCategories` narrows that **default** set by `metadata.category` (ignored when there is an explicit selection). jsonld (`job-board`) and notion-pages (`company`) survive this.
5. Per-site loop `:847-876`, in order:
   - no scraper → `not_registered` row with `notRegisteredDetail` (retired / disabled / outside markets / not registered) `:848-854`;
   - outside markets → skip; a row **only if named** (`effectiveSites.length`) `:855-861` (Spec 10032);
   - **credentials (Spec 10040 G1)** → `!hasAnyCredential(meta, input.auth)` skip; a `not_registered` row with `missing credentials` **only if named** `:862-869`. `hasAnyCredential` is at `packages/plugin/src/config/credentials.ts:14-23`;
   - list mode and `requiresSearchTerm` → skip with an `empty` row whose detail is `LIST_MODE_SKIPPED_DETAIL` **and** a `keyword_required` problem source `:870-885`. This happens on any selection, named or not.
6. The `not_registered` details for markets and credentials are in `NAMED_UNREGISTERED_DETAILS` (`packages/plugin/src/config/retired-sources.ts:64-69`), so such rows count as neither failed nor a problem (`isNamedUnregisteredRow` `:90-94`). Spec 10040 §2 G1 records the rule: "A category or default selection skips it silently", and "Assay's end line … is unchanged" (`.specify/specs/10040-credentials-and-browser/spec.md:22-24, 37-39`). **[code]**

**Fit:** a "needs a company target" skip belongs in the same loop, after credentials, with the same shape: on a category or default selection, skip silently; on a named selection, either run (and let the plugin report `bad_input`) or add a row. The `requiresSearchTerm` precedent fits less well, because it adds a `keyword_required` problem source, which Assay's D27 rule turns into a stale-source warning (`assay/packages/triggers/src/ingest/run-sync.ts:532`). **[code]** / **[inferred]**

There is no existing manifest flag for "needs companyUrl/companySlug"; `isAts` is the only related one, and it drives the default and `companySlug` selections (`:804-811`). **[code]**

### 3. Survey: plugins in Assay's categories that need an input a category search lacks

Assay categories (`assay/packages/triggers/src/ingest/config.ts`): keyword runs `DEFAULT_KEYWORD_SITE_CATEGORIES` = job-board, niche, regional, remote, government, freelance; full runs `DEFAULT_FULL_SITE_CATEGORIES` = the same plus `company`. Neither includes `ats`. **[code]** Assay's sync never sends `companyUrl` or `companySlug`: they appear only in `jobs-api/src/types.ts` (schema) and in mapping job output (`map-job.ts:34`, `job-store.ts:192`). **[measured]** (grep)

Plugin counts by declared category (literal `category:` in `*.service.ts`): company 1663, ats 185 (+1 with double quotes, rippling), niche 35, regional 24, job-board 16, remote 13, government 7, freelance 2. Total `@SourcePlugin` services 1947. All 186 `ats`-category plugins set `isAts: true`, and no `isAts` plugin has another category. **[measured]**

Method **[measured]**: (a) a script that flagged an early `return` after `if (!<companyUrl|companySlug|slug|url|…>)` in each non-ats, non-company plugin; (b) grep for `input.companySlug` or `input.companyUrl` in every non-ats plugin, then a read of each hit; (c) grep for `logger.warn/log('No …' | 'Missing …' | 'requires …')` outside `source-ats-*`.

| Plugin | Category | Needs | Without it | Reports | Assay runs that hit it |
|---|---|---|---|---|---|
| `source-jsonld` | job-board | `companyUrl` | `jsonld.service.ts:51-55` WARN `No companyUrl provided for JSON-LD scraper`, `JobResponseDto([])` | row `empty`, no detail, not a problem | keyword and full |
| `source-notion-pages` | company | Notion page id in `companySlug` or `companyUrl` | `packages/plugins/source-notion-pages/src/notion.service.ts:56-61` WARN `No Notion page id in companySlug/companyUrl for Notion scraper`, `JobResponseDto([])` | row `empty`, no detail, not a problem | full only |

**Count: 2.** **[measured]** / **[code]**

Cleared on reading (not affected) **[code]**:
- `source-jobsbylevel` (niche): `companySlug` is an optional filter (`jobsbylevel.service.ts:282`).
- `source-exa`, `source-builtin`: false positives (a result's `url`, a robots branch).
- 35 company plugins read `input.companyUrl`/`companySlug` but fall back to their own default board (e.g. `source-company-4earth_tech/src/four-earth-tech.service.ts:91-92`, `source-company-comma_ai/src/comma-ai.service.ts:101-102`, `source-company-stratolaunch/src/stratolaunch.service.ts:177-180`). Only notion-pages returns empty (`[measured]`: grep for `JobResponseDto([])`/`bad_input` within 8 lines of the input read across all 35).
- The other `companyUrl` hits in job-board/regional/niche plugins (indeed, linkedin, glassdoor, reed, …) set `companyUrl` on **output** jobs.

Limit **[inferred]**: the survey matches the input names, not a semantic check. A plugin that needs another input under an unusual name (an env-configured board, say) is not covered, but the "No/Missing" warn grep found no other candidate.

### 4. What Assay sees from source-jsonld today and under each option

Assay's sync consumes the NDJSON **end line** only: `problemSources`, `problemSourcesTotal`, `complete`, `stopReason`, `sourcesFailed` (`assay/packages/jobs-api/src/stream.ts:28-62`; `assay/packages/triggers/src/ingest/run-sync.ts:352-375, 450-476`). No per-source row parsing was found in `jobs-api/src` or `run-sync.ts`. **[measured]** (grep) Its D27 stale-source rule judges only sources with stored jobs that went stale (`run-sync.ts:526-560`). jsonld and notion-pages never return a job without a target, so neither has rows in Assay's store. **[inferred]**

| | jsonld `perSource` row | In `problemSources`? | `sourcesFailed`? | Trommel log | Assay sync effect |
|---|---|---|---|---|---|
| Today | `empty`, 0, no detail | no | no | 1 WARN per search (plus notion's on full runs) | none |
| A. Recategorise (e.g. `ats`, +`isAts`) | absent (not selected) | no | no | gone from category runs; returns on `companySlug`-only searches (jsonld joins the ATS set) | none |
| A'. Recategorise to `ats` without `isAts` | absent | no | no | gone; but `siteCategories:['ats']` then selects jsonld (it becomes the only non-isAts `ats` plugin) | none |
| B. Manifest flag skipped at selection (G1 style) | absent on category/default; named + no target → plugin `bad_input` row, or a `not_registered`-style row | no on category; yes (`bad_input`) if named without target | no on category | gone from category runs | none |
| C. Leave, demote the WARN to debug | `empty`, 0 | no | no | WARN gone; the fan-out still spends one slot | none |

All three keep Assay's end line identical for its category syncs. **[code]** for the selection paths; **[inferred]** for "none" in Assay, from the fields it reads. Every option still needs Assay told, because `GET /api/sources` categories (A) or the `perSource` row set (A, B) change for any client that lists them. **[inferred]**

### 5. Options

#### A. Recategorise jsonld (and notion-pages)

- **Change:** `category: 'ats'`, with or without `isAts: true`.
- **Cost:** two manifest lines plus a spec. `GET /api/sources` and the OpenAPI docs show them as ATS, which they are not. With `isAts`, every `companySlug`-only search also runs them: jsonld warns there instead, and notion-pages tries the slug as a Notion page id on every ATS slug search. Without `isAts`, `siteCategories:['ats']` (which today selects nothing, because the default set excludes isAts) would select exactly these two. **[code]** (`jobs.service.ts:804-831`) / **[inferred]**
- **Contract:** category in `/api/sources` changes; a category search stops running them. Assay's sync: no effect.
- **Verdict:** this lies about the category and moves the warn to another path. Not recommended.

#### B. Manifest flag skipped at selection (recommended)

- **Change:** `IPluginMetadata.requiresInput?: ReadonlyArray<'companyUrl' | 'companySlug'>` (any-of; jsonld `['companyUrl']`, notion-pages `['companySlug','companyUrl']`), next to `requiresSearchTerm` (`packages/plugin/src/interfaces/plugin-metadata.interface.ts`). Check it in the per-site loop after credentials (`jobs.service.ts:862-869`): when none is supplied, skip silently on a category or default selection, exactly as G1 does.
- **Named without the input:** the smallest choice is to run the plugin and have both return `new ScrapeDiagnostics('bad_input', 'companyUrl required')` instead of a bare empty (which also takes both off the `noDiagnostic` baseline). A caller who named the site gets a failed row that says why. The alternative is a `not_registered` row with a new `NAMED_UNREGISTERED_DETAILS` entry, but that reason means "no scraper", and this one is registered. **[inferred]**
- **Cost:** about 20 lines of core code plus 2 manifest lines and 2 plugin returns, a spec (selection change), unit tests in `jobs.service` for both selection kinds and in both plugins for `bad_input`, and a `docs/API_CHANGELOG.md` note. Cheap at runtime: `metadataBySite` is already built per request (`:816-818`).
- **Contract:** a category or default search no longer runs or lists them (one or two fewer `perSource` rows, one fewer `sourcesRun` if counted); `problemSources` is unchanged. A named search without a target gets `bad_input` (a failed reason) where today it got `empty`. Assay names neither, so its sync sees no change. Note to Assay: "jsonld and notion-pages are no longer run on category searches; they never returned jobs there."
- **Also fits** the next plugin of this kind with no new special case.

#### C. Leave as is, demote the WARN

- **Change:** `logger.warn` → `logger.debug` in both plugins.
- **Cost:** two lines; no spec needed for the selection contract (a log-level change, like Spec 10045).
- **Contract:** none.
- **Downside:** every Assay keyword search still dispatches a no-op source, taking one fan-out slot and one `perSource` row. Its `empty` row still reads to any client as "searched, nothing found", which is false. **[inferred]**

#### Recommended default

**B**, with the named case answered by a `bad_input` diagnostic from the plugin. It removes the noise and the false `empty` row, matches G1's settled selection rule (Spec 10040), covers notion-pages too, and changes nothing Assay's sync reads. Do C instead only if plan 12 wants no core change. Even then, both plugins should return `bad_input` rather than a bare empty (`.claude/rules/plugins.md` "an empty board and a failed request must stay distinguishable"), but on a category search that makes them failed rows and puts them in `problemSources`, which Assay would alarm on. So C should **not** take the `bad_input` part, and that is one more reason to prefer B.

### Open questions

- Flag name and shape: `requiresInput` any-of list, or two booleans (`requiresCompanyUrl`, `requiresCompanyTarget`)? Recommend the any-of list.
- Named without target: plugin `bad_input`, or a selection-time 400 like T-3007 when it is the only site? Recommend `bad_input`; a 400 adds a second path to `assertSearchable`.
- Should `GET /api/sources` show the flag? Recommend yes, next to `requiresSearchTerm` if that is shown there (not checked).

---

## 2. Plan 12 candidate R2: plugin WARN lines during a scrape

Read-only research at `a3f2b64b3` (develop, 0.11.1). Tags: **[M]** measured (a command run here), **[C]** read in code, **[I]** inferred.

### Answer in brief

- Plugin `warn` lines are mostly the only trace of what went wrong, unlike plugin `error` lines. In a random sample of 30, none repeats a diagnostic that the fan-out logs at warn or error. 9 of the 30 are failures the plugin swallows and returns as `empty`, which the fan-out logs at debug.
- Demoting `warn` in a scrape context the way `error` is demoted (option a) would hide three kinds of line: those failures, StartupJobs being broken, and four `@ever-jobs/common` warns that print inside a scrape and say things no diagnostic says.
- **Recommended default: (e) + (c).** (e) applies Spec 10044's repeat window to plugin warns inside a scrape: the first copy of each line prints at warn, and repeats print at debug for `EVER_JOBS_LOG_REPEAT_MINUTES`. (c) fixes StartupJobs, jsonld and Glassdoor. Option (e) was not in the brief; it is added here because it keeps the information and still removes the repeats that made the 117 lines.

### 1. ScrapeAwareLogger: what it demotes and why `warn` was left out

- **[C]** `apps/api/src/logging/scrape-aware-logger.ts:10-23` overrides only `error`. When `getScrapeContext()?.site` is set (`:12`), it prints the message at `debug` with its context and stack (`:18-22`). Otherwise it calls `super.error`. `warn`, `log`, `debug` and `fatal` are inherited unchanged from `ConsoleLogger`.
- **[C]** It is installed in `apps/api/src/main.ts:24` (`new ScrapeAwareLogger({ logLevels: resolveLogLevels(process.env) })`). It reaches every plugin `new Logger(...)` through `Logger.overrideLogger` (spec §2, "Why it reaches every plugin").
- **[C]** The scrape context covers only the plugin call. `runWithScrapeContext(scrapeContext, run)` is at `apps/api/src/jobs/jobs.service.ts:1826`, inside `dispatch`. The circuit-breaker wrap (`:1844-1846`), the deadline and catch lines (`:1858+`), the per-reason line in `noteSource` (`:1310-1312`) and `Incomplete crawl` (`:1354`) all run outside it.
- **Why `warn` was left out [C]:** spec 10045 §2 has one line, "**Unchanged.** Plugin `warn`, `log` and `debug` lines", and plan 11 Step 1 says "plugin `warn` lines unchanged" (`docs/plans/completed/2026-12-08-plan-11-after-0-9-0.md:246`). G3's stated problem is the ERROR log alone: the spec's title, §1 and §5 count only ERROR lines. G3's evidence is that all 1,949 plugin files that call `logger.error` also set diagnostics, "so no failure goes unreported" (plan 11 G3 row, line 53). No such check was made for `warn`, and the spec records no reason for excluding it. Its scope was simply ERROR. **[I]** As §2 below shows, that check would not have passed for `warn`.

### 2. Plugin `logger.warn(` calls

**[M]** Counted with `grep -rE "logger\.warn\(" packages/plugins --include=*.ts`, excluding `__tests__`:

| Measure | Count |
| --- | --- |
| Files | 328 |
| Plugins | 321 of 1,956 |
| Calls | 1,353 |
| Calls followed within 4 lines by `return new JobResponseDto([]);` (no diagnostic) | 447 |
| Calls followed within 4 lines by `return null` / `return []` / `{ data: null }` from a helper | 288 |
| Calls followed within 5 lines by `ScrapeDiagnostics(` / `classifyScrapeError(` / `diagnostics =` | 52 (~4%) |
| `No companySlug or companyUrl provided for X scraper` (template text) | 119 |
| `No companySlug provided for X scraper` | 30 |
| Per-job or detail messages (`Error processing/mapping/parsing …`, `detail`, `description`) | ~400 |

The extraction script and its TSV output are in the session scratchpad: `/private/tmp/claude-501/-Users-jason-dev-washplant-trommel/48658f68-c6f4-4508-90ac-7f4c5aa316f7/scratchpad/warns.tsv`.

#### A sample of 30, drawn at random (seed 12) [C]

For eight of these plugins I checked that the only diagnostic is set in the outer `catch` (`classifyScrapeError(err)`): mokahr:143, traffit:111, apploi:162, employmenthero:164, jobsdb:86, roubler:166, railsjobs:78, applicantstack:133. Their warn paths return without throwing, so the row reads `empty`, or `ok` with fewer jobs.

| # | Site | What the warn reports | Class |
| --- | --- | --- | --- |
| 1 | railsjobs.service.ts:50 | empty or invalid RSS; returns `[]` with no diagnostic | **U-masked** |
| 2 | ats-wellfound wellfound_ats.service.ts:94 | `__NEXT_DATA__` missing; returns diagnostic `empty` with a detail | **dup, but the diagnostic logs at debug** (empty → debug) |
| 3 | ats-occupop :158 | one job dropped on a processing error | U-per-job |
| 4 | devitjobs :69 | one item dropped on a mapping error | U-per-job |
| 5 | ats-taleez :81 | no companySlug or companyUrl | input |
| 6 | ats-brassring :84 | tenant could not be resolved | input |
| 7 | jobsdb :102 | response JSON did not parse; returns `[]` | **U-masked** |
| 8 | ats-dvinci :63 | no slug or URL | input |
| 9 | ats-teamtailor :42 | no slug | input |
| 10 | ats-workable :372 | detail fetch failed; job kept without detail | U-per-job |
| 11 | ats-hireful :87 | host could not be resolved | input |
| 12 | ats-fountain :92 | one opening dropped | U-per-job |
| 13 | ats-roubler :222 | feed JSON did not parse; returns null | **U-masked** |
| 14 | ats-oleeo :126 | one role dropped | U-per-job |
| 15 | ats-paycom :87 | no slug or URL | input |
| 16 | ats-workday :350 | pagination stopped advancing; truncated at N | **U-truncation** (row reads `ok`) |
| 17 | ats-subscribehr :147 | one role dropped | U-per-job |
| 18 | ats-applicantstack :151 | board empty or retired; returns `[]` | **U-masked** (a dead slug that Spec 10035 would want to see) |
| 19 | ats-niceboard :66 | no slug or URL | input |
| 20 | ats-dvinci :69 | slug could not be resolved | input |
| 21 | ats-skeeled :293 | one card failed to parse | U-per-job |
| 22 | golangjobs :70 | one item dropped | U-per-job |
| 23 | ats-mokahr :228 | listing answered HTTP 4xx/5xx; returns `{data:null}` | **U-masked** (the status code exists only here) |
| 24 | simplyhired :284 | detail fetch failed | U-per-job |
| 25 | ats-paycom :245 | job 4xx; returns null | U-per-job |
| 26 | ats-paychex :124 | one job dropped | U-per-job |
| 27 | ats-traffit :139 | tenant feed 4xx or network error; returns null | **U-masked** |
| 28 | ats-apploi :184 | profile HTTP status or fetch failure; returns null | **U-masked** |
| 29 | ats-elmo :129 | one role dropped | U-per-job |
| 30 | ats-employmenthero :198 | feed fetch failed (transport); returns `{data:null}` | **U-masked** |

**Tally:**

| Class | Count | Meaning |
| --- | --- | --- |
| Duplicate of a diagnostic the fan-out logs at warn or error | 0 of 30 | |
| U-masked | 8, plus #2 | The failure reaches the fan-out as `empty` or `ok`, which log at debug, so the plugin's warn is the only line at the default level. |
| U-per-job | 12 | A job was dropped, or is missing detail. No diagnostic exists for this. |
| U-truncation | 1 | |
| Input | 8 | The caller left out a required companySlug or URL. Expected, low value, and repeated on every search when it fires. |

#### The lines from run 61, outside the sample [C]

- **StartupJobs** (`source-startupjobs/src/startupjobs.service.ts`):
  - `:112` warns "Primary API failed (…), trying feed.json fallback".
  - If feed.json throws, `:139` logs at **error**, which ScrapeAwareLogger now prints at debug, and `:140` returns `[]`.
  - `:48` then warns "returned empty or invalid response" and returns `new JobResponseDto([])` with no diagnostic.
  - **[I]** Run 61 counts 10 "primary failed" lines and 10 "empty response" lines, and no `Feed.json returned unexpected format` line (`:136`). So the fallback threw on every search. Since 0.11.0 the source is broken, the fan-out logs `empty` at debug, and the two warns are the only visible trace.
- **Glassdoor** (`source-glassdoor/src/glassdoor.service.ts:81,95`):
  - It warns `Glassdoor <detail>; not sending the search request`, then returns `ScrapeDiagnostics('blocked', detail)` with the same text.
  - The fan-out logs `blocked` at warn, once an hour per (site, reason) (`apps/api/src/jobs/source-log-level.ts:19,54-64`).
  - This is a **true duplicate**: 10 plugin lines against roughly 3 fan-out lines in 2.5 h.
- **jsonld** (`source-jsonld/src/jsonld.service.ts:53`): warns `No companyUrl provided…` and returns `[]` with no diagnostic. **Input class.** The cause is the `job-board` category (run 61), not the logger.

### 3. Warns in the fan-out, common and plugin layers that must stay visible

**[C]** Spec 10044's map (`source-log-level.ts:12-28`) puts these reasons at warn: `robots_disallowed`, `robots_unreachable`, `blocked`, `rate_limited`, `timeout`, `partial`, `browser_unavailable`, and `fetch_error` when it is a 429. All are logged in `noteSource` (`jobs.service.ts:1310-1312`), outside the scrape context. A demotion keyed on the scrape context does not touch them, and neither does `Incomplete crawl` (`:1354`) or the circuit-breaker transitions. The breaker's `wrap` resolves after `runWithScrapeContext` has returned (`jobs.service.ts:1826` sits inside `dispatch`; the breaker lines are at `circuit-breaker.service.ts:302,307,565,572`). **[I]** The breaker lines are outside the context by AsyncLocalStorage semantics; I did not run a test to confirm it.

**Warns in `@ever-jobs/common` that are emitted inside a scrape context, so a naive demotion would hide them [C]:**

| Line | What it says | Covered elsewhere? |
| --- | --- | --- |
| `http/crawl/egress-guard.ts:378` | `Refused connection to <host>: resolves to <address>` | **No, and this is deliberate.** The comment at `:374-376` says the address goes only to the server log, because the diagnostic must not carry it. The row reads `bad_input` "resolves to a private address", with no address. Demoting the warn removes the only record of the address. **Must stay.** |
| `browser/browser-pool.ts:396` | `No browser in this process (<reason>)`, once per process | **No.** The probe first runs from a plugin's `BrowserPool.isBrowserAvailable()` (dice:281, simplyhired:120, tesla:229, tesla-playwright:98, kula_ai:262), so it fires inside a scrape. The fan-out's `browser_unavailable` row does not carry the Playwright or Chromium path reason. **Must stay.** |
| `http/crawl/robots.ts:425` | robots.txt too costly to evaluate, once per origin | **No.** Robots refusals are thrown, not logged (findings §2), so this is the only line explaining why an allowed path became `robots_unreachable`. Should stay. |
| `http/http-client.ts:1601,1888,2192` and `browser-pool.ts:755` | Retry-After over the maximum; host cooling down | Partly. The row is `rate_limited` at warn, but the bucket and the Retry-After length are only in this line. Lower value, and a repeat window covers it. |
| `browser-pool.ts:900,974,986` | headful refused, context cap, a context closed | Operational and rare. Keep. |
| `canonical-key.ts:87`, `location-parser.ts:380,391`, `host-limiter.ts:488,499`, `robots.ts:565,585`, `crawl/env.ts:524` | Bad env value; a queue watcher threw | **[I]** These read env lazily, possibly on first use inside a scrape. A bad setting would then be hidden. |

### 4. Options

| Option | Cost | Risk of hiding something actionable | Effect on the 24 h checks |
| --- | --- | --- | --- |
| **(a)** Override `warn` in `ScrapeAwareLogger` the way `error` is overridden | About 10 lines plus tests. No plugin is touched. | **High.** It hides the U-masked failures (now broken StartupJobs, dead ApplicantStack slugs, MokaHR and Traffit 4xx: 9 of 30 in the sample), Workday truncation and per-job drops. It also hides the common-layer lines in §3: the egress address, the browser reason and robots cost. With the `error` demotion already in place, a source that fails through a swallowed path becomes completely invisible at default levels. | The WARN count falls close to the fan-out's own lines. `Search outcome:` and the per-reason lines are unchanged, but they read `empty` for these sources, so the checks lose their only signal of the failure. |
| **(b)** Demote `warn` only when the plugin also returns a diagnostic | Medium-high. The logger cannot know the result when the line is written. It would buffer warns in the scrape's AsyncLocalStorage store, with a bound, and flush them after `dispatch` returns (`jobs.service.ts:1826`) depending on `response.diagnostics`. That changes line ordering and timing, needs a memory bound, and affects every search. | Low. It keeps the U-masked and per-job lines because those carry no diagnostic. But it removes only the ~4% that duplicate (Glassdoor). Run 61's StartupJobs and jsonld lines have no diagnostic and would stay. | Small: −10 Glassdoor lines in run 61's 117. |
| **(c)** Fix the noisy plugins one by one | Small for each. StartupJobs: return `fetch_error` when both endpoints fail (a real bug: since 0.11.0 the failure shows only as warns). jsonld: the category change already noted in run 61; needs its own spec plus a note to Assay. Glassdoor: drop the warn or move it to debug, since it repeats its `blocked` diagnostic. | None. Each change is reviewed. | Removes about 40 of 117 lines (StartupJobs 20, Glassdoor 10, jsonld 10). StartupJobs becomes a `fetch_error` per-reason line at ERROR, once an hour. That is correct, but the ERROR count rises and the checks should expect it. |
| **(d)** Leave it | None. | None. | 117 WARN lines per 2.5 h stay. The checks already read `Search outcome:` and the per-reason lines, not the raw WARN count, so the cost is the noise. Run 61 itself reads them that way. |
| **(e)** *(added)* Repeat window for plugin warns inside a scrape. In `ScrapeAwareLogger.warn`, while `getScrapeContext()?.site` is set, key on (site, logger context, message). The first copy prints at warn; repeats print at debug for `EVER_JOBS_LOG_REPEAT_MINUTES`, reusing Spec 10044's setting and its 0 = off. The map needs a size bound. | About 30 lines plus tests, in `apps/api` only. **[I]** The message is the exact text: per-job lines carry ids and stay distinct (none are suppressed), while constant lines (StartupJobs, jsonld, Glassdoor's fixed detail) collapse. | Low. Every distinct line still prints once an hour, and every common-layer line in §3 keeps its first copy. A message with a varying part, such as a timestamp in the error text, is not collapsed; that is the safe direction. | **[I]** Run 61's ten-search pattern drops from about 40 lines of these sources to about 4–8 (first copies, then hourly). The checks are unaffected because they read the same lines. |

**Recommended default: (e), then (c) for StartupJobs, with jsonld and Glassdoor as cheap follow-ons.**

- (e) removes repetition, which is what made the 117 lines, without removing any information. It reuses one setting operators already have and matches Spec 10044's "once per window" rule.
- (c) for StartupJobs fixes a real outage that the logger change of 0.11.0 made close to invisible.
- Reject (a): the 30-line sample and §3 show that plugin warns, unlike plugin errors, are often the only record of a failure.
- (b) is the right idea in principle, but it costs too much for the ~4% it would remove.
- A wider follow-up, for later: the 447 `return new JobResponseDto([])` paths that warn and return no diagnostic. A codemod over them was rejected for `error` in Spec 10045 because of upstream conflicts, and the same objection applies here.

### 5. Upstream divergence

- **[C]** `docs/upstream-review/deviations.md:109` (Spec 10045, ADAPT) already names `main.ts`'s logger and `ScrapeAwareLogger`, and says a port touching `main.ts`'s logger keeps it. Options (a), (b) and (e) change only `apps/api/src/logging/`, which exists only in the fork, so they touch no upstream file. They need that row amended, or a new row with the new spec, and nothing else. **[I]** There is no new conflict surface.
- **[C]** Row 108 (Spec 10044) owns `EVER_JOBS_LOG_REPEAT_MINUTES`. If (e) reuses that setting, it should cite the row. Note that `SourceOutcomeLog` lives in `apps/api/src/jobs/source-log-level.ts`.
- **(c)** edits upstream plugin files: `startupjobs.service.ts`, `jsonld.service.ts` and the manifest category, and `glassdoor.service.ts`. Each needs a deviations row of its own or an amended one. **[I]** Glassdoor's challenge detection (`glassdoor.utils.ts:114-127`) already looks fork-specific. I did not check whether it has a row.
- **[I]** No plugin-wide codemod is proposed, so the conflict concern that led Spec 10045 to reject one does not arise.

---

## 3. R3: robots.txt timeouts and elixirjobs (plan 12 candidates)

Researched 2026-12-09 at repo HEAD `a3f2b64b3` (0.11.1). No repo file edited. Each claim is tagged **[code]** (read in code), **[doc]** (read in a repo doc), **[measured]** (live request, below) or **[inferred]**.

### 1. The robots.txt fetch path

| Question | Answer | Evidence |
|---|---|---|
| Timeout | 10 s cap, `EVER_JOBS_CRAWL_ROBOTS_FETCH_TIMEOUT_MS` (default `10000`, `0` = no cap, `0` under `legacy`). The axios timeout is min(cap, request timeout); the request timeout defaults to 60 s | [code] `packages/common/src/http/crawl/env.ts:222` (default), `:361-365` (reader), `:371-375` (`robotsFetchTimeoutMs` min); `http-client.ts:2135-2141` (applied to the fetch) |
| What a timeout produces | `fetchEntry` turns any thrown non-local error into `outcome: 'unreachable'`, `status: null`. Under `respect` with `EVER_JOBS_CRAWL_ROBOTS_UNREACHABLE=disallow` (default) the URL is **refused**: `refusal: unreachable (network error)` → `RobotsUnreachableError` (`ERR_CRAWL_ROBOTS_UNREACHABLE`), reason `robots_unreachable`. Under `crawl-delay` or `off` it is allowed | [code] `crawl/robots.ts:524-536` (unreachable entry), `:380-384` (decide), `crawl/errors.ts:65-66` |
| Kept good copy | If the origin already had a parsed/missing copy in this process, an expired copy keeps deciding while one background refetch runs. An unreachable refetch extends the old copy by the error TTL, up to 30 days after its last good fetch. The search does not wait for that refetch | [code] `crawl/robots.ts:490-505` (`refreshStale`), `:71` (`ROBOTS_STALE_MAX_MS`) |
| Failure cache | 5 min (`EVER_JOBS_CRAWL_ROBOTS_ERROR_TTL_MS`, default `300000`); a good copy lasts 24 h. The cache is per process, so a restart starts with no copy | [code] `crawl/robots.ts:57-61` (defaults), `:536`; [doc] `docs/CRAWL_POLICY.md` §12 |
| Pacing slot | Yes. The fetch calls `limiter.acquire(bucket, …)` on the page's own bucket and holds the slot until the request ends (at most 10 s on a cap hit). Since Spec 10041, when a queue-wait limit is shorter than the interval, the fetch spends no interval | [code] `http-client.ts:2131`, `:2143-2151`, `finally release()` |
| Cool-down | A cap hit does **not** cool the bucket (`!capHit`). A timeout at the uncapped request timeout, or a 5xx or reset, applies `serverErrorCooldownMs` when robots back-off is on | [code] `http-client.ts:2172-2184` |
| Log lines | The fetch itself: `debug` failure line, plus one `log` (Nest INFO) line `robots.txt <url> did not answer within 10000 ms …; retried after the error TTL`, once per origin per error TTL. The source's row: `robots_unreachable` → `warn` in Spec 10044's map, repeated at most once per `EVER_JOBS_LOG_REPEAT_MINUTES` per (site, reason, level) | [code] `http-client.ts:2171-2178`; `apps/api/src/jobs/source-log-level.ts:18`, `:53-60` |
| Circuit breaker | Neutral. `isCircuitNeutralError` treats `robots_disallowed`/`robots_unreachable` (thrown or as a diagnostic) as no sample; the breaker calls `onNeutral` and records nothing. The search still counts the source failed and stops its remaining work (`refusalFromError`) | [code] `packages/plugin/src/circuit-breaker/circuit-breaker.service.ts:101-107`, `:163-174`, `:416-422`; `apps/api/src/jobs/jobs.service.ts:466-482` |

What a production cap hit costs **[inferred from the code above]**:
- **Cold cache (first fetch after a restart):** the source is refused as `robots_unreachable` for that search and for 5 min after. The fetch holds the bucket's slot for 10 s.
- **Warm cache (24 h refresh):** the old copy keeps deciding, so there is no refusal. The background refetch holds the slot for 10 s.

The run-61 window had three restarts (0.9.0 deploy, 0.10.0 at 22:20, 0.11.0 at 02:50) **[doc]** `docs/log.md:18`. The run-61 summary does not say whether a `robots_unreachable` row followed each timeout.

### 2. Why these hosts are fetched under `EVER_JOBS_MARKETS=US`

| Host (as the plugin uses it) | Plugin | Category | Market tag | Under US |
|---|---|---|---|---|
| `www.jobindex.dk` (`/jobsoegning`) | `source-jobindex` | `regional` | `countries('DK')` | **not registered** since 0.9.0 |
| `jobs.undp.org` (`/rss_feeds/rss.xml`) | `source-undpjobs` | `government` | `GLOBAL` (explicit) | registered |
| `www.pyjobs.com` (`/rss`) | `source-pyjobs` | `niche` | untagged → global | registered |
| `remotefirstjobs.com` (`/remote-jobs.rss`) | `source-remotefirstjobs` | `remote` | `GLOBAL` (explicit) | registered |
| `elixirjobs.net` (`/rss`) | `source-elixirjobs` | `niche` | untagged → global | registered |

Evidence **[code]**:
- endpoints: each plugin's `src/<id>.constants.ts:1`;
- categories: `@SourcePlugin` in `jobindex.service.ts:27`, `undpjobs.service.ts:21`, `pyjobs.service.ts:27`, `remotefirstjobs.service.ts:26`, `elixirjobs.service.ts:27`;
- tags: `packages/plugin/src/config/source-markets.ts:79`, `:150`, `:156`, and `sourceMarket` defaults an untagged site to global at `:161-163`.

None of the five plugins sets a `crawl` manifest, so each runs on the default policy **[code]** (the `grep crawl|robots` in their services is empty).

**Does the market skip come before the robots fetch?** Yes. `isOutsideMarkets` runs at discovery, and an out-of-market board is never registered (`plugin-discovery.service.ts:87-93`), so it never makes a request, its robots.txt included **[code]**. Only `countries` boards are skipped this way. `request-country` boards are dropped per request, before the fan-out (`source-markets.ts:186-204`) **[code]**.

**So why jobindex.dk?** Under 0.9.0 or later with `US`, jobindex makes no request at all. The timeouts must come from before 0.9.0 was deployed **[inferred]**:
- The run-61 window starts at 2026-12-08 05:25 UTC.
- `v0.9.0` was tagged at 17:46 UTC (`git for-each-ref`) **[measured locally]**, so 0.7.0/0.8.0 ran for most of that day.
- `EVER_JOBS_MARKETS=US` was set on 0.8.0 at 15:20 UTC, but "nothing reads it until Phase 2" **[doc]** `docs/log.md:427`.
- Since 0.10.0 startup logs `Markets: US (32 boards not registered …)` **[doc]** `docs/log.md:37`, `:176`.

Run 61's "0.9.0 until 18:32" label does not fit a 17:46 tag, and nothing accounts for 18:32 to 22:20. Check: ask home-cluster for the 5 jobindex lines' timestamps and the release running at each. A jobindex line after the 0.9.0 deploy would be a bug.

The other three are global and registered, so their robots.txt is fetched on every keyword search that selects their category **[code]**. undpjobs is already `robots_disallowed` on every search (`CRAWL_POLICY.md` §12 list). Its timeout changed only the reason, not the outcome.

### 3. Live requests (2026-12-09, UTC; one GET each, sequential, no redirects followed, 15 s timeout, UA `EverJobs-research/1.0 (+https://github.com/jrmatherly/Trommel)`)

All went through the sandbox's local HTTP proxy (`HTTPS_PROXY=127.0.0.1:64807`), not from the cluster's egress.

| Start | URL | Status | Time | Notes |
|---|---|---|---|---|
| 15:43:56 | `https://www.jobindex.dk/robots.txt` | — (curl 28, timeout) | 15.006 s, 0 bytes | **[measured]** no answer through this egress, as in production |
| 15:44:11 | `https://jobs.undp.org/robots.txt` | 200 | 0.555 s | `User-Agent: * / Disallow: /`, so everything is disallowed |
| 15:44:11 | `https://www.pyjobs.com/robots.txt` | 200 | 0.189 s | only `/job/*/apply` disallowed; `/rss` allowed |
| 15:44:12 | `https://remotefirstjobs.com/robots.txt` | 200 | 0.177 s | `/api/` etc. disallowed; `/remote-jobs.rss` allowed |
| 15:44:12 | `https://elixirjobs.net/robots.txt` | 200 | 0.649 s | only `/login`, `/admin` disallowed |
| 15:44:12 | `https://elixirjobs.net/rss` | 200 | 0.519 s | 23,779 B RSS, 10 items, newest `pubDate` 03 Dec 2026 |

Reading **[inferred]**:
- jobindex.dk's robots.txt did not answer from two different egresses on two days. It is a standing problem, not a one-off. Earlier it answered: production read it on 2026-12-07 and refused only queries of 3+ words (`docs/questions.md:294`).
- The other three answer in under 0.6 s now, so their single timeouts were transient.
- elixirjobs answers now, as it did at Spec 10035's check (2026-12-08 16:07 UTC, `.specify/specs/10035-retire-closed-boards/spec.md:24`). Its 5xx comes and goes. It is not gone.

### 4. elixirjobs

- **Plugin [code]:** `packages/plugins/source-elixirjobs`, `@SourcePlugin({ site: Site.ELIXIRJOBS, name: 'ElixirJobs', category: 'niche' })` (`elixirjobs.service.ts:24-28`). Endpoint `ELIXIRJOBS_RSS_URL = 'https://elixirjobs.net/rss'` (`elixirjobs.constants.ts:1`). No market tag, so it is global. No crawl manifest.
- **History:**
  - Production 500 on 2026-12-08.
  - Spec 10035 §2 checked it the same day: 200 RSS, "production's 500 was transient", not retired **[doc]** `10035 spec.md:24`.
  - Kept registered by the Spec 10035 tests (`docs/log.md:291`).
  - 0.11.0, 02:50 to 05:25 UTC on 2026-12-09: 2 ERROR lines, `fetch_error - … 5xx` **[doc]** `docs/log.md:22`.
  - Run 61's rule: "Retire it if the 0.11.0 24 h report shows it failing all day" **[doc]** `docs/log.md:26`.
  - Live 15:44 UTC today: 200 **[measured]**.
- **How boards are retired [code + doc]:**
  - Add an entry `{ question: 'Q-NNN', removeIn: '<next minor>' }` to `RETIREMENTS` in `packages/plugin/src/config/retired-sources.ts:26` (empty today).
  - Discovery then never registers it. A request that names it gets `not_registered` with detail `retired (Q-NNN)` (`:57-61`), logged at debug (`source-log-level.ts:16`).
  - The package and `Site` value stay until `removeIn`. The next release deletes them in its own spec: Q-162 retired in 0.9.0 and Spec 10042 deleted in 0.10.0; Q-163 retired in 0.10.0 and Spec 10049 deleted in 0.11.0 (`docs/questions.md:28-73`).
  - The next free question number is **Q-166** (Q-163, Q-164 and Q-165 are used; no Q-166 or later exists).
  - Each retirement had live evidence that the board was gone or unfixable. A board that comes back leaves the list (Q-163 resolution).
- **Volume [measured]:** 10 items, newest 6 days old. A retirement loses little, but it is also live, so it does not meet Q-162/Q-163's bar ("closed" or "cannot return jobs").

### 5. Options

#### 5a. robots.txt timeouts

| Option | Effect | Verdict |
|---|---|---|
| A. Raise the 10 s cap (or `0` for jobindex) | Helps only a host that answers in 10 to 60 s. jobindex gave nothing in 15 s here, and the other three answer in under 1 s | no: does not fix the observed cases [inferred] |
| B. Shorter error TTL (e.g. 60 s) | Assay searches about every 15 min, so a 5 min TTL already expires between searches. Shorter only means more fetches inside one burst | no measurable gain [inferred] |
| C. Treat a cap hit as transient (allow, or no refusal on a cold cache) | Deviates from RFC 9309 §2.3.1.4 and Spec 10007's `disallow`. A global allow switch already exists (`EVER_JOBS_CRAWL_ROBOTS_UNREACHABLE=allow`), and the owner chose `respect` (Q-150) | no |
| **D. Nothing in code; close it with evidence (default)** | Ask home-cluster for the timestamps and release of the 5 jobindex and 3 one-off lines, and whether a `robots_unreachable` row followed. Expected: jobindex only before 0.9.0, and the one-offs on a cold cache after a deploy or harmless stale refreshes | **recommended** |
| D′. If a jobindex line appears on 0.9.0+ under `US` | A market-skip bug: it gets its own spec | conditional |

Optional small doc fix with D: `CRAWL_POLICY.md` §12 says "Jobindex is refused only for queries of three or more words". That is stale now that its robots.txt does not answer, and it applies only to deployments without `US`.

#### 5b. elixirjobs

| Option | Effect | Verdict |
|---|---|---|
| A. Retire now under a new Q-166 (removal target 0.13.0 if retired in 0.12.0) | Ends the ERROR lines, but the board is live (200 today, 200 at Spec 10035's check). This breaks Q-162/Q-163's rule that a board is retired only once gone or unfixable | no, not yet |
| **B. Wait for the 0.11.0 24 h report (~02:50 UTC 2026-12-10), as run 61 decided (default)** | The report decides: failing all day → write Q-166 and retire in the next release. Intermittent → keep it | **recommended** |
| C. Demote its 5xx to warn, or add a per-source retry | Hides or works around a site fault. `fetch_error` 5xx is error by Spec 10044's design, and retries belong to `HttpClient` | no |

### Checks for the next report
1. Timestamps and release for each of the 5 jobindex.dk robots timeouts. Any on 0.9.0+ is a bug.
2. Whether `robots_unreachable` rows for undpjobs, pyjobs and remotefirstjobs followed their timeouts, and whether each came right after a deploy.
3. The count and spread of elixirjobs ERRORs across the 0.11.0 24 h window (all day, or bursts).

---

## 4. Plan 12 leftovers, research (read-only), 2026-12-09

Base: `develop` at `a3f2b64b3` (0.11.1). No repo file edited. Scratch scripts are in
`/private/tmp/claude-501/-Users-jason-dev-washplant-trommel/4eac2933-7d84-4acb-ad96-b29a82f42dfb/scratchpad/`
(`a*.ts`, `c.ts`, `d.ts`, `e.ts`, `icu.mjs`, `icu*.json`, `a-fixtures-all.txt`), run with
`TS_NODE_PROJECT=tsconfig.base.json ts-node --transpile-only -r tsconfig-paths/register`.

Tags: **[M]** measured, **[R]** read in code, **[I]** inferred.

| Item | Affects Assay | Default | Size |
| --- | --- | --- | --- |
| A `City - CA` reads as Canada | yes: a job can be dropped by its US filter | fix now (dash follows the comma rule) | S |
| B Workday list-level `On Site` | a little (On Site instead of unknown) | fix now, or drop | XS |
| C Santander, Bolívar, Puducherry, Quebec | no | nothing to do (optional pin test) | 0 / XS |
| D ICU 79 names | no (HM and TF have no jobs) | fix with A or later: pin HM and TF, alias both spellings | XS |
| E `bad_input` row without an ERROR line | no | gate: get the row's site first; then log caller-input rows | XS |

---

### A. `San Francisco - CA` parses as Canada

**How wide the collision is [M].** `parseLocationText('Springfield - XX')` for the 50 states, DC and 5 territories:
27 state codes read as a country after a dash: AL Albania, AZ Azerbaijan, AR Argentina, CA Canada, CO Colombia,
DE Germany, GA Gabon, ID Indonesia, IL Israel, IN India, KY Cayman Islands, LA Laos, ME Montenegro, MD Moldova,
MA Morocco, MN Mongolia, MS Montserrat, MO Macao, MT Malta, NE Niger, NH Vanuatu, NC New Caledonia, PA Panama,
SC Seychelles, SD Sudan, TN Tunisia, VA Vatican City. PR, GU, VI, AS, MP read as their own countries. The other
23 codes give `state`. So it is not only CA: `Atlanta - GA`, `Boston - MA`, `Denver - CO`, `Philadelphia - PA`,
`Wilmington - DE`, `Indianapolis - IN` and `Boise - ID` all get a foreign country [M].

**The comma form is the other way round [M].** `Toronto, CA`, `Pune, IN`, `Berlin, DE`, `Atlanta, GA` all give
`state` (the default `EVER_JOBS_LOCATION_PREFER_US_STATE=true`). Only the dash form keeps the country
(`isSubdivisionTail`, `packages/common/src/utils/location-parser.ts:1397-1401`: `if (usSubdivision(t)) return !countryIn(t, opts);`) [R].
Spec 10046 §3.2 chose this to avoid new regressions for `Toronto - CA` and `Pune - IN` [R].

**Fixtures [M].** `rg` over `packages/plugins/**` outside `src/` for `<Capitalised words> - <colliding code>`
(full list in `a-fixtures-all.txt`):

| Label | Board | Today | Meaning |
| --- | --- | --- | --- |
| `San Francisco - CA` (in a `;` list with `New York City - NY`, `Frisco - TX`, `Cottonwood Heights - UT`, `Seattle - WA`) | `source-company-sofi` | Canada | California |
| `Los Angeles - CA` | `source-company-saatva` | Canada | California |
| `Walnut Creek - CA` | `source-company-saatva` | Canada | California |
| `California - LA` | `source-company-nuro` | state CA, country Laos | Los Angeles |
| `Remote - CA`, `Remote - AZ`, `Remote - LA` | thedutchie, anteristech, renaissancelearning-nam | state (qualifier rule runs first) | US state, already right |
| `AI Creative Specialist - CO` | agencywithin | a title, not a location | n/a |

US-city cases: 4 labels in 3 boards. Foreign-city cases with a colliding code: **0**. The only foreign city with a
dash and a US-territory code is `Curitiba - PR` (`source-ats-inhire`, Brazil's Paraná), which reads as Puerto Rico
today [M]; foreign dash labels in the fixtures otherwise use non-colliding codes (`Guanajuato - MX`, `Biarritz - FR`,
`São Paulo - SP` gives `name: 'SP'`) [M]. The fixtures are a small sample (about 15 dash-code location labels in all) [M].

**Assay [R].** `assay/packages/triggers/src/ingest/country-filter.ts:29-48`: `jobCountries` reads only
`location.country`, each `locations[].country` and `countryCode`; a job is outside when it has at least one known
country and none is allowed. With `JOBS_SYNC_COUNTRIES=US`:
- Saatva's `Los Angeles - CA` job: countries `{CA}` → outside; dropped in `drop` mode, counted and sampled in `dry-run` (the default).
- SoFi's five-office job: the four US offices carry a state and no country, so they add nothing; San Francisco adds Canada → the whole job is outside [R, then M on the parse output]. Same for any multi-office job whose only colliding office is the one with a country.
- The label shown is `San Francisco, Canada` (the `labels` field) [M].
Which mode production runs is not recorded in either repo [I: unknown].

**Proposed rule.** Make the dash tail follow the comma form: a code that is both a US state and a country reads as
the state when `preferUsStateCode` is on (the default), exactly as `City, XX` does; with the option off, keep today's
country. One line in `isSubdivisionTail` (`return opts.preferUsStateCode || !countryIn(t, opts)`), plus the tests.
- **Why this one:** one rule for both separators, an existing operator switch, no new table. The deployment that wants
  the country reading (a non-US one) already sets `EVER_JOBS_LOCATION_PREFER_US_STATE=false` for the comma form.
- **Risk:** `Toronto - CA` becomes California and `Pune - IN` Indiana in a default deployment. The fixtures hold 0 such
  labels; 4 labels go from wrong to right. `Curitiba - PR` would become state PR (no country), so Assay keeps it
  instead of dropping it (today it is dropped as Puerto Rico, wrong either way). `California - LA` becomes state LA
  (Louisiana) after `California`; still wrong, but no foreign country. `dedupKey` changes once for every affected job.
- **Alternatives, not recommended:** a known-US-city table (large, never complete, and `Springfield` is everywhere);
  the plugin's market tag (company boards are not tagged, Spec 10033, so it would not reach SoFi or Saatva) [R:
  `packages/plugin/src/config/source-markets.ts:10-11`]; `EVER_JOBS_MARKETS=US` (ties the parser to a deployment setting
  it does not read today).
- **Size:** S: one condition, a Q-096-style test table (the 27 codes, `Toronto - CA` with the option off), re-run of the
  parser-calling plugin slices as Spec 10046 did (1,004 packages). Needs a spec, an API changelog line and a note to Assay.

### B. Workday hybrid job without a fetched description reads `On Site`

**Mechanism [R].** `packages/plugins/source-ats-workday/src/workday.service.ts:743-757`: `explicitOnSite` is the
whole-value `On-site` test on `info?.remoteType ?? listing.remoteType`; `onSiteWorkFromHomeType` withholds `On Site`
when the description has one of Assay's hybrid or remote phrases. A list-level posting (past the detail cap,
`DEFAULT_WORKDAY_MAX_DETAIL_FETCHES = 50`, `workday.constants.ts:42`, or past the time budget) has `detail = null`, so
`description` is null and the guard cannot see a "3 days a week in the office" line. If the list row's `remoteType` is
`On-site`, the job gets `On Site`.

**How often [M].** The recorded Workday data carry no `remoteType` at all: 56 fixture files with 169 `jobPostingInfo`
details and 58 files with 213 list rows (`externalPath`), 0 `remoteType` keys. The only `remoteType` in tests is
in `workday.service.spec.ts`'s hand-built cases. So the frequency in production cannot be measured from the repo; it
needs tenants that fill `remoteType` with `On-site` on their list rows and have more than 50 postings, and a hybrid
phrase only in the description [I]. Likely rare.

**Assay [R/I].** Assay's first rule reads `On Site` before anything else (Spec 10047 §1). Without it, a list-level job
has no description in Assay either, so Assay would read it as unknown. Harm: unknown becomes On Site for a job whose
body says hybrid. When a later sync fetches the detail, the value flips (no `dedupKey` change: work mode is not in it [I]).

**Fix.** Pass `explicitOnSite && detail !== null` (only a fetched posting can be checked against its description).
That matches Spec 10047's own rule ("errs towards withholding `On Site`"). Cost: list-level on-site jobs lose `On Site`
and go back to unknown, as before 0.11.0. Size XS (one condition, one test with `detail = null`). Default: fix now if
plan 12 touches Workday anyway; otherwise drop until Assay shows a wrong `On Site`.

### C. `Santander`, `Bolívar`, `Puducherry`, `Quebec` after a dash read as regions

**Current behaviour [M]:** `Bucaramanga - Santander`, `Cartagena - Bolívar`, `Pondicherry - Puducherry`,
`Montreal - Quebec` and `Quebec City - Quebec` all give city plus `state`, no country, the same as the comma form.
`Office - Santander` gives city `Office`, state Santander (a site name read as a city; the known cost).
**Fixtures [M]:** no dash form of these four names anywhere under `packages/plugins` outside `src/`; the only hits are
comma forms (`Montreal, Quebec, Canada`, `Montréal, Quebec`). No test in `packages/common/__tests__` names them [M].
**Assay [R]:** no country is added, so the US filter keeps these jobs as before; no effect.
**Default:** nothing to do. Optional XS: pin the four region readings in the Q-096 suite so a future
`REGION_NAMES_THAT_ARE_CITIES` edit is a choice, not an accident.

### D. ICU 79 names

**Runtimes [M]:** Homebrew `node` v26.14.0, ICU 79.1. `mise exec node@26` is v26.15.0, ICU 78.3; mise's 26.14.0,
24.24.0 and 22.24.0 are also ICU 78.3. `.nvmrc` pins 26.14.0.

**Every alpha-2 region name, ICU 79.1 against 78.3 [M]** (`icu.mjs`, all 676 two-letter codes): exactly three differ:
- `HM` "Heard & McDonald Islands" → "Heard Island & McDonald Islands"
- `SH` "St. Helena" → "St. Helena, Ascension & Tristan da Cunha" (already overridden, run 57)
- `TF` "French Southern Territories" → "French Southern and Antarctic Lands"

Names with a comma: only `SH` on ICU 79. Other punctuation, the same on both: `BU`/`MM` "Myanmar (Burma)", `CC` "Cocos
(Keeling) Islands", `CD`/`ZR` "Congo - Kinshasa", `CG` "Congo - Brazzaville"; CD, CG and MM are overridden, CC re-parses
(parentheses rule) [R: `location-parser.ts:680-685`, 750-770].

**dedupKey [M].** `canonical-key.ts` canonicalises the country through `canonicalCountryName` [R]. On each runtime:
- HM and TF: the canonical name is that runtime's CLDR spelling, so a job keyed on ICU 78.3 and on 79 gets different
  keys; and the other runtime's spelling does not resolve at all (`canonicalCountryName('Heard Island & McDonald Islands')`
  is null on 78.3; `'Heard & McDonald Islands'` is null on 79).
- SH: `St. Helena` on both; the long ICU-79 name resolves on 79 but is null on 78.3.

**One more gap [R/M].** `regionNameFromCode` (`packages/common/src/utils/country-name.ts`) has no overrides; on ICU 79 it
returns the comma name for SH. Six plugins call it (Lever, Rippling, Workday, Inhire, WTTJ, jobsbylevel). Their emitted `country` for an SH job would be the comma name on ICU 79 [M for the function, I for the
plugins' paths]. Uninhabited HM and TF, and SH, have no jobs in the fixtures [I: none seen].

**Assay:** no practical effect. **Default:** XS, do it before a Node release bundles ICU 79: pin HM and TF in
`ISO_DISPLAY_OVERRIDES` to the 78.3 spellings, add both spellings of HM, TF and SH to `ISO_NAME_ALIASES`, and make
`regionNameFromCode` apply the overrides (or call `isoDisplay`). Can ride with A.

### E. A `bad_input` row in `Search outcome:` without an ERROR line

The production fact (run 61, `docs/log.md:22-27`): 0.11.0 pod started 02:50 UTC, window 02:50-05:25, 10 searches,
2 ERROR lines (both elixirjobs 5xx), latest outcome holds `bad_input 1`.

**How a row is logged [R].** `apps/api/src/jobs/jobs.service.ts:1303-1327` `noteSource` logs each row whose
`sourceLogLevel` is not debug at `outcomeLog.levelFor(row, stopped)`; `source-log-level.ts:26` maps `bad_input` to
error. `bad_input` from a plugin is any 4xx other than 401/403/407/429, or "not found", or an egress block
(`packages/models/src/dtos/scrape-diagnostics.dto.ts:245, 318-321`).

**Ways a `bad_input` row has no ERROR line:**
1. **Rows added after the logging loop [R].** `jobs.service.ts:1420-1442` push `companyDomain:<domain>` rows (Spec 5095,
   an unresolved domain beside a valid selector) and `location:<x>` rows (Spec 1700, over the location cap), both
   `bad_input`, into `perSource` after `noteSource` ran. They are counted in the summary (`:1448`), never get a
   per-row line, and are not in `act on`. Assay's sync sends neither (`assay/packages/triggers/src/ingest/config.ts:236-300`
   has no location or companyDomain; country `USA` only) [R]; the MCP server's `search_jobs` sends `locations` and cuts
   them at its own maximum (`apps/mcp/src/tools.ts:308`) [R]; a direct caller can send either.
2. **Repeat suppression [R].** `SourceOutcomeLog.levelFor` (`source-log-level.ts:54-64`) gives debug to the same
   (site, reason, level) within `EVER_JOBS_LOG_REPEAT_MINUTES` (default 60, `configuration.ts:86`; unset in production).
   The map is per process and the pod started at 02:50, so the first such row in the window would still log at
   ERROR. It explains a missing line only if the ERROR line was there and the count missed it [I: unlikely].
3. **Stopped rows [R+M].** A row from a call a bound stopped, or not attempted, is debug. But those rows are never
   `bad_input`: the stop errors classify as `timeout` (deadline skip, mid-flight abandon) or `unknown` (job ceiling,
   caller gone) [M: `e.ts`], and a multi-location `notAttempted` row carries a refusal reason, which is never
   `bad_input` (`refusalFromDiagnostics`, `:492-499`) [R]. So this path, which run 61 suggested, cannot produce it.
4. **Spec 10045's demotion [R].** `ScrapeAwareLogger` demotes errors only inside a scrape context; `noteSource` runs after
   `await workers[i]` (`:1247-1248`) in the request's context. elixirjobs' row lines did print at ERROR in the same
   window, which shows the path works [R from log.md].

So the likeliest source is path 1: a `companyDomain:` or `location:` row from a caller other than Assay's sync (MCP,
manual) [I]. Assay is not affected (it reads `perSource` only for its own sync, which cannot produce these rows) [I].

**Default: gate.** Ask home-cluster for the row's site (the `perSource` entry, or the request's caller) in the 0.11.0
24 h report. If it starts with `companyDomain:` or `location:`, the XS fix is to log those caller-input rows once per
search at warn (the operator cannot act on a caller's bad domain, so error is the wrong level for them) and say so in
Spec 10044's table; if it is a real source, the cause is something this read did not find and needs a debug-level log.
