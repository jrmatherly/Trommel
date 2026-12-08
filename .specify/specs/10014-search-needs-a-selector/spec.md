# Spec 10014 — A search must name its sources

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10014 |
| Status       | done |
| Area         | Search selection (`apps/api/src/jobs`), `@ever-jobs/models`, MCP server, CLI |
| Last updated | 2026-12-06 |

Plan 7 Phase B ([`docs/plans/completed/2026-12-06-plan-7-audit-follow-ups.md`](../../../docs/plans/completed/2026-12-06-plan-7-audit-follow-ups.md)); owner decisions D2 and D3 in [Q-153](../../../docs/questions.md). Figures are labelled **read** (from code, with the place) or **measured**.

## 1. Problem

A search that names no source crawls every live non-ATS source. With auth off, an empty body is a valid search, and the global validation pipe drops unknown keys (`whitelist: true`, `forbidNonWhitelisted: false`), so `{"foo":1}` becomes `{}` too. In the 2026-12-06 audit `{}` ran 1,771 scrapers (measured). Most callers never mean this: a typo in a key name, a client that forgot its selector, or an agent probing the API all start a crawl of every board.

Every route (REST JSON, NDJSON, `/analyze`, GraphQL, the CLI) reaches `JobsService.runSearch`, or `assertSearchable` first on the NDJSON route (`jobs.controller.ts:444`) (read). `runSearch` selects (read, line numbers as of `0c18b3fa`: `jobs.service.ts:718-765`):

1. `siteType` ∪ the plugins `companyDomain` resolves to;
2. else the ATS site a `companyUrl` names;
3. else every ATS plugin, for a bare `companySlug`;
4. else every plugin that is not `isAts` (the default).

`siteCategories` narrows whichever of 3 and 4 applies, so it loses only to `siteType`, `companyDomain` and an ATS `companyUrl` (`:772-785`); `{ companySlug, siteCategories: <the seven> }` selects no source today. `siteCategories: []` parses to no filter (`search-input.ts:164`) (read).

## 2. Who sends no selector today

Read on 2026-12-06:

| Caller | When | Change |
| --- | --- | --- |
| Assay full sync (`assay/packages/triggers/src/ingest/config.ts:233-241`) | `JOBS_SYNC_FULL_SITE_CATEGORIES` empty, the default (its `config.test.ts:132` asserts no `siteCategories`) | Assay sends the seven non-ATS categories (§5, Task B4) |
| MCP `get_salary_insights` (`apps/mcp/src/tools.ts`) | always | sends the seven categories |
| MCP `search_jobs` | no `source` and no `company` | sends the seven categories |
| CLI `search` (`apps/cli/src/commands/search.command.ts:196`) | no `--site` and no `--company-slug` | sends the seven categories |

Not affected (read): the CLI `search` reading a JSON body from stdin builds the request from that body as an API caller would, so `{}` there is the 400; Assay's keyword sync always sends categories (`DEFAULT_KEYWORD_SITE_CATEGORIES`); Assay's `analyzeJobs` client method has no caller; the CLI `compare` command sends one `siteType` per site; `JobsAggregator.aggregate` has no production caller.

## 3. Contract

A search **selects sources** when at least one holds:

- `siteType` is non-empty;
- `companyDomain` resolves to a plugin. A `companyDomain` that resolves to none, with no `siteType`, resolving domain or ATS `companyUrl` beside it, is already a 400 with its own message, checked first, so that message wins; `companySlug` and `siteCategories` do not rescue it;
- `companyUrl` is on a known ATS board host. A `companyUrl` on any other host is not a selector: alone it ran the default crawl with the URL passed to every plugin, and is now the 400;
- `companySlug` is set (D3: all ATS plugins, as today);
- `siteCategories` is non-empty. `['ats']` with no slug is a selector and stays a 200 with no jobs, as today.

A search that selects no source is a **400** on every route, before any scraper runs. The message names the selectors and how to ask for everything; it is built from `DEFAULT_SEARCH_CATEGORIES`:

> A search must name its sources: send siteType, companyDomain, companyUrl (an ATS board), companySlug, or siteCategories. To search every default source, send siteCategories: ["job-board","niche","regional","remote","government","freelance","company"].

**Every default source (D2).** The seven non-ATS categories select exactly today's default, when sent with no other selector: beside a bare `companySlug` they select nothing (§1). `@ever-jobs/models` exports them as `DEFAULT_SEARCH_CATEGORIES` (`SITE_CATEGORIES` without `'ats'`), and a script test proves the equality for every registered plugin (Task B2). No new field.

**Escape hatch.** `EVER_JOBS_EMPTY_SEARCH` accepts `refuse` (the default) or `allow`; anything else stops the boot (`assertEnv`, the Spec 10013 form). `allow` restores today's behaviour. It is removed one release after Assay ships its change (a row in `docs/questions.md`).

*Amended 2026-12-08 by [Spec 10026](../10026-remove-empty-search-allow/spec.md):* `allow` was removed in 0.8.0 and stops the boot with a message saying so; unset or `refuse` boots, and a search that names no source is always the 400.

## 4. Non-goals

- No new field such as `allSources: true` (D2).
- A bare `companySlug` stays allowed (D3).
- `siteCategories` keeps losing to `siteType` and `companyDomain`.
- The validation pipe's `whitelist` settings stay as they are; the 400 above catches the case they leave open.

## 5. Rollout and the Assay contract

The change is breaking for a caller that sends no selector, so the order is fixed:

1. **Trommel, no behaviour change:** `DEFAULT_SEARCH_CATEGORIES` (B2), the MCP server (B3) and the CLI (B3b) send the seven categories.
2. **Assay (B4):** when `JOBS_SYNC_FULL_SITE_CATEGORIES` is empty, the full sync sends `siteCategories` with its own copy of the seven values. Any Trommel since Spec 1720 accepts the field, so Assay can ship first. Released and deployed to the cluster.
3. **Trommel (B5):** the 400, after step 2 is confirmed from Assay's report and the cluster's running image.

Landing: the owner asked on 2026-12-06 for B5 to land on `develop` before Assay's change is deployed. Landing deploys nothing; the release that carries it, `v0.6.0`, is tagged only after home-cluster reports Assay `v0.3.7` deployed.

Assay's agreement (the Assay session, 2026-12-06): agreed. It checked the claims against its code: every request to Trommel goes through `buildSyncPlan` (the cron route `apps/web/lib/jobs-sync-route.ts` and the in-process task `run-sync.ts`), keyword mode always sends categories, `analyzeJobs` has no caller, and a request's `siteCategories: []` falls through to the setting and then the default, so an empty list never reaches Trommel. Its change: `DEFAULT_FULL_SITE_CATEGORIES` in `packages/triggers/src/ingest/config.ts` holds the seven values in this spec's order, and full mode always sends `siteCategories` (the request's list, else `JOBS_SYNC_FULL_SITE_CATEGORIES`, else the default). Planned release: Assay `v0.3.7`, image `ghcr.io/jrmatherly/assay-web:v0.3.7` (the web image sends the request; the Trigger.dev tasks POST to its sync route). Released 2026-12-06: signed tag `v0.3.7` on `5ee08daa` (B4 is that commit), CI run 47678736440 and release run 47679411824 green, web image `assay-web:0.3.7@sha256:e3834eec…8a9c55` (tag, run and digest checked from here). Deployed about 17:38 UTC on 2026-12-06 by home-cluster `de16c5ec` (home-cluster session's report): Assay `/api/health` reports commit `5ee08daa`, the assay-web pod runs `sha256:e3834eec…8a9c55` with 0 restarts, and the Trommel pods still run `v0.5.0` (api `sha256:97148d93…aa58e7`, mcp `sha256:68e81f0d…`). Not yet observed: a nightly full sync from `v0.3.7` carrying `siteCategories`. Trommel's `v0.6.0` may now be tagged.

The cross-repo decision (Assay's full sync names its categories; Trommel refuses a search with no selector) is for the owner to log in the private decision log.

## 6. Test plan

- **B2.** Every non-`isAts` plugin declares a category in `DEFAULT_SEARCH_CATEGORIES`, every `isAts` plugin declares `'ats'`, and more than 1,500 plugins are non-ATS.
- **B3.** `get_salary_insights`, and `search_jobs` with no `source` and no `company`, send the seven categories in each key style (`camel`, `snake`, `both`); `search_jobs` with a `source` sends `siteType` and no categories; `MCP_DEFAULT_SEARCH_CATEGORIES` equals `DEFAULT_SEARCH_CATEGORIES`.
- **B3b.** CLI `search` with no `--site` sends the seven categories and no `siteType`; with `--site linkedin`, `siteType: ['linkedin']` and no categories; with `--company-slug acme`, no categories.
- **B5.** `{}` is a 400 naming the selectors from both `assertSearchable` and `searchJobsWithDiagnostics`, and no scraper runs; `{"foo":1}` through `createGlobalValidationPipe()` is the same 400; `siteCategories: DEFAULT_SEARCH_CATEGORIES`, `siteType: ['linkedin']`, `companySlug: 'acme'` and `siteCategories: ['ats']` pass; `siteCategories: []`, `siteType: []`, a keyword alone and a non-ATS `companyUrl` are the 400; with `EVER_JOBS_EMPTY_SEARCH=allow`, `{}` passes; `EVER_JOBS_EMPTY_SEARCH=maybe` stops the boot naming the two values.
  *Amended 2026-12-08 by [Spec 10026](../10026-remove-empty-search-allow/spec.md):* `allow` now stops the boot with a removal message, and `maybe` names `refuse` alone.

Each test fails before its change and passes after; `test:core`, `test:scripts` and the type check stay green.
