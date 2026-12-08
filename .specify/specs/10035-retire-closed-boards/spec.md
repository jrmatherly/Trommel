# Spec 10035 — retire boards that have closed

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10035 |
| Status       | done |
| Area         | `packages/plugin` (`config/retired-sources.ts`, discovery), the four plugins' `@deprecated` notes, `apps/mcp`, README, docs |
| Last updated | 2026-12-08 |

Plan 10 Phase 5, decision C1 ([plan](../../../docs/plans/completed/2026-12-08-plan-10-markets-and-locations.md)); Q-162. Line references are **read** at `4b4fb5464`. Ships in 0.9.0.

## 1. Problem

Some boards fail on every search because they no longer exist. Retirement today has one detail and one removal target for every source (`RETIRED_SOURCE_DETAIL = 'retired (Q-159)'`, `retired-sources.ts:22`; discovery logs "removal target 0.9.0", `plugin-discovery.service.ts:70`), and Q-159 is the naukri decision.

## 2. Evidence (one GET each to the plugin's own endpoint, 2026-12-08 16:07 UTC, User-Agent "Ever Jobs research")

| Board | Endpoint | Answer | Verdict |
| --- | --- | --- | --- |
| drupaljobs | `jobs.drupal.org/all-jobs/feed` | redirects to the Drupal Association's closure page ("As of September 2026, jobs.drupal.org is no longer available") | gone: retire |
| functionalworks | `functional.works-hub.com/api/graphql` | redirects to `works-hub.com/api/graphql`, 404 | gone: retire |
| crunchboard | `www.crunchboard.com/jobs.rss` | 403, Cloudflare `error code: 1014` (CNAME cross-user banned), as in the research | gone: retire |
| androidjobs | `androidjobs.io/jobs.rss` | redirects to `/not-found`, 404; the home page was 404 too | gone: retire |
| elixirjobs | `elixirjobs.net/rss` | 200, an RSS channel | answers again: production's 500 was transient |
| nodesk | `nodesk.co/api/jobs/` | 404 | live board, plugin endpoint broken: plan 10 Phase L |
| iosdevjobs | `iosdevjobs.com/jobs.rss` | 404 | live board, plugin endpoint broken: plan 10 Phase L |
| jobsacuk | `www.jobs.ac.uk/jobs?keywords=engineer` | 404 | live board, plugin endpoint broken: plan 10 Phase L |
| web3career | `web3.career/api/v1` | redirects to its API documentation page (a token is now required) | live board, plugin broken: plan 10 Phase L |

## 3. Decisions

- `RETIREMENTS: Readonly<Partial<Record<Site, { question: string; removeIn: string }>>>` holds each retired source's question and removal release; `RETIRED_SOURCES: readonly Site[]` stays, derived from it, so its callers keep working (`scripts/__tests__/mcp-sources.spec.ts`, `scripts/generate-mcp-source-ids.ts`, the export). `retiredDetail(site)` is `retired (<question>)`; `notRegisteredDetail` uses it; every such string is in `NAMED_UNREGISTERED_DETAILS`. `RETIRED_SOURCE_DETAIL` stays `'retired (Q-159)'`.
- naukri, joinrise and echojobs keep Q-159 and 0.9.0 (deleted in plan 10 Phase 6). drupaljobs, functionalworks, crunchboard and androidjobs join with Q-162 and 0.10.0; their services are marked `@deprecated` with that target.
- Discovery logs each source's own detail and removal target.
- The four leave the MCP source list (`apps/mcp/src/tools.ts`, `index.ts`, the generated ids) and the README's source tables and `siteType` list, and join its "Retired sources" section, as Spec 10022 did.

## 4. Non-goals

Fixing or retiring the four live boards with broken plugins (plan 10 Phase L); deleting the four packages (0.10.0).

## 5. Test plan

Shown failing on `4b4fb5464` first: `retired-sources.spec.ts` — the seven sources, each one's detail and removal target, `isNamedUnregisteredRow` for `retired (Q-162)`; discovery skips drupaljobs and logs `retired (Q-162), removal target 0.10.0`; a search naming drupaljobs gets a `not_registered` row with `retired (Q-162)`; `mcp-sources.spec.ts` passes after regeneration.

## 6. Records

Q-162; `docs/UPGRADE_GUIDE.md`, `docs/API_CHANGELOG.md` (0.9.0, unreleased); README; the deviations row for the retired list; plan 10 Phase L gains the broken-plugin item; `docs/index.md`, `docs/log.md`.
