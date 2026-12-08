# Spec 10026 — Remove `EVER_JOBS_EMPTY_SEARCH=allow`

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10026 |
| Status       | done |
| Area         | `apps/api` (`config/configuration.ts`, `config/env-check.ts`, `jobs/jobs.service.ts`) |
| Last updated | 2026-12-08 |

Plan 9 Phase 5 ([`docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md`](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md)), decision E6; resolves [Q-154](../../../docs/questions.md) as option A. Amends [Spec 10014](../10014-search-needs-a-selector/spec.md) §3 "Escape hatch". Line references are **read** at `1955c8ca6`.

## 1. Problem

Spec 10014 made a search that names no source a 400 and kept `EVER_JOBS_EMPTY_SEARCH=allow` for one release, for callers not yet updated. That release has shipped (0.6.0, then 0.7.0), and nothing needs it:

- Production never set it: home-cluster's Trommel HelmRelease sets no `EVER_JOBS_EMPTY_SEARCH` (plan 9 E6, checked 2026-12-08).
- Assay names its categories in both syncs (`assay/packages/triggers/src/ingest/config.test.ts:196`); a full sync never sends an empty search.
- The MCP server and the CLI send the seven default categories themselves (Spec 10014 B3, B3b).

A setting nobody needs is one more way to crawl every non-ATS source (about 1,770 scrapers) by accident.

Where it lives today:

- `apps/api/src/config/configuration.ts:127-134`: `search.emptySelection`, `'allow'` when the variable reads `allow`, else `'refuse'`.
- `apps/api/src/config/env-check.ts:107-111`: `assertEnv` refuses any value other than `refuse` or `allow`.
- `apps/api/src/jobs/jobs.service.ts:618-630`: `assertSelectsSources` returns early when `search.emptySelection` is `allow`; its JSDoc names the setting.
- `apps/api/src/jobs/jobs.controller.ts:437-441`: a comment names an entry "written under `EVER_JOBS_EMPTY_SEARCH=allow`".
- Nothing else reads `search.emptySelection`: not the MCP server, the CLI, the GraphQL resolver, the health or config output (read: `grep -rn emptySelection` over `apps/` and `packages/`).

## 2. Contract

- **`EVER_JOBS_EMPTY_SEARCH` unset, blank or `refuse`** (any case, surrounding whitespace ignored): the server boots, and a search that names no source is a 400 with `NO_SOURCE_SELECTED_MESSAGE`, exactly as under Spec 10014's default. No route, message or status changes.
- **`EVER_JOBS_EMPTY_SEARCH=allow`** (any case, surrounding whitespace ignored): `assertEnv` stops the boot with this problem, in the Spec 10013 form (`Invalid environment: …`):

  > EVER_JOBS_EMPTY_SEARCH=allow was removed in 0.8.0 (Spec 10026): a search that names no source is always a 400. Unset EVER_JOBS_EMPTY_SEARCH, and send siteCategories ["job-board","niche","regional","remote","government","freelance","company"] to search every default source

  The category list is built from `DEFAULT_SEARCH_CATEGORIES`. A silent fallback to `refuse` was rejected: an operator who set `allow` relies on the old fan-out and should learn at deploy, not from a caller's 400s.
- **Any other value**: stops the boot as today, the message now `EVER_JOBS_EMPTY_SEARCH="<value>" is not refuse`.
- The configuration key `search.emptySelection` is removed, and `assertSelectsSources` no longer reads configuration: the early return goes, not kept as a vestigial option. The variable stays as a documented accepted name only so that a deployment that sets `refuse` boots.

## 3. Non-goals

- Removing `refuse` as an accepted value: a deployment that set it keeps booting (removing it is a later, separate decision; nothing gains from breaking those deployments now).
- Any change to the selection rules, the message of the 400, or the routes that call `assertSearchable` (Spec 10014 §3 stands).
- The washplant workspace's `trommel.env.example` (outside this repository; the owner is told).

## 4. Test plan

- `apps/api/src/config/__tests__/env-check.spec.ts`: `refuse`, ` Refuse `, `''` and unset boot; `allow` and ` ALLOW ` stop the boot with a message naming `removed in 0.8.0`, `Spec 10026` and the default categories; `maybe` stops it with `is not refuse`; `configuration()` has no `search.emptySelection`.
- `apps/api/src/jobs/__tests__/empty-search.spec.ts`: the case "`EVER_JOBS_EMPTY_SEARCH=allow` keeps the old default fan-out" becomes "a configuration that still says `allow` changes nothing": with a configuration stub answering `allow` for `search.emptySelection`, `{}` is still the 400 from both entry points and no scraper runs. The B5 cases are unchanged and still pass.
- The two service harnesses that set `allow` to test the default fan-out (`jobs.service.list-mode.spec.ts`, `jobs.service.spec.ts`) drop it, and their cases that sent no selector send `siteCategories: DEFAULT_SEARCH_CATEGORIES`, which selects the same non-ATS plugins. The two list-mode cases that tested a no-selector search itself change: "without `siteCategories` the default selection is unchanged" sends the seven categories and says so; "an empty `siteCategories` array does not narrow" becomes "is a 400 and no plugin runs".
- New tests fail on `1955c8ca6` (shown in the implementation's report). Checks: type check, `npm run test:scripts`, `npm run lint:docs`, `npm run test:core`.

## 5. Records

- `docs/API_CHANGELOG.md`: Breaking, `allow` removed; the 400 for a no-source search can no longer be turned off.
- `docs/UPGRADE_GUIDE.md` 0.8.0: a breaking note (unset it; a deployment that sets `allow` does not boot).
- `.env.example`: the line says `refuse` is the only value.
- `docs/upstream-review/deviations.md` row 79: no `allow` setting.
- Spec 10014 §3 "Escape hatch": amended, pointing here. Q-154: done.
- `AGENTS.md` §7 "Live requests" and `CLAUDE.md`: keep "treat every server as the older kind"; `allow` exists only before 0.8.0.
- The washplant workspace's `trommel.env.example`: reported to the owner, not edited.
