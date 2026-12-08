# Spec 10037 — small fixes after 0.9.0

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10037 |
| Status       | in progress |
| Area         | `scripts/wire-company-source-tail.ts`, `scripts/__tests__/plugin-registration.spec.ts`, `packages/plugin` (discovery, `SOURCE_MARKETS`), `source-dice`, `source-jooble`, docs |
| Last updated | 2026-12-08 |

Plan 11 Phase 1, decision S1 ([plan](../../../docs/plans/2026-12-08-plan-11-after-0-9-0.md); evidence in [findings §7 Part B](../../../docs/plans/2026-12-08-plan-11-findings.md)). Line references are **read** at `5ba9d5383`. Item numbers are S1's.

## 1. Problem

The 0.9.0 review and plan 11's research left six small code defects and three doc corrections:

1. `wireTail` adds a `GLOBAL` market tag unless the exact line `[Site.KEY]: GLOBAL,` exists (`wire-company-source-tail.ts:158-165`). A board already tagged by hand (`countries('PT')`) gets a second key, a duplicate property that only the type check catches, after the script reported success.
2. The registration check tolerates up to nine plugins whose `Site` it cannot resolve (`plugin-registration.spec.ts:313`, `toBeGreaterThan(pluginIds.length - 10)`). Every plugin resolves today, so the slack only hides a future one.
3. The startup line `Markets: US (N boards outside)` (`plugin-discovery.service.ts:107-109`) counts only the boards left unregistered. The four `request-country` boards (indeed, glassdoor, adzuna, careerjet; `source-markets.ts:113-128`) are registered and checked per request, so an operator can't see them. `UPGRADE_GUIDE.md:20` quotes the old line and has a garbled sentence.
4. The Spec 10022 row in `deviations.md` still says naukri, joinrise and echojobs await deletion in 0.9.0. (Docs.)
5. The new-source-plugin skill gives an exact plugin count that goes stale. (Docs.)
6. bayt's market tag (`source-markets.ts:64`) lists eight countries, but a request for any other country searches `/en/international/`, whose countries the plugin lists in `BAYT_EXTRA_COUNTRIES` (`bayt.constants.ts:51-62`). A Jordan or Lebanon deployment would drop bayt. Spec 10033's table says the fallback stays "within them", which is wrong.
7. `DICE_SEND_EXPIRES_AT` and `DICE_MAX_DETAIL_FETCHES` warn on every scrape for a bad value (`dice.detail.ts:85-107`).
8. `README.md:962-965` credits four job fields to Naukri, which was deleted. (Docs.)
9. Jooble's API requires `keywords`, but Jooble doesn't declare `requiresSearchTerm`, so a list-mode run (Assay's full sync) spends its daily quota on a search with no keyword.

## 2. Decisions

1. The tag test checks for the key `[Site.KEY]:` anywhere in the `SOURCE_MARKETS` table body, whatever its value.
2. The check asserts the list of plugins without a resolved `Site` is empty, so a failure names them.
3. Discovery also counts registered `request-country` boards when markets are set. The line becomes `Markets: US (N boards not registered, M checked per request)`. `UPGRADE_GUIDE.md` 0.9.0 is corrected to match, because the line ships unreleased in 0.10.0's log and the guide quotes it; the 0.10.0 section names the change.
4. The deviations row says what `RETIREMENTS` holds today and that the three were deleted in 0.9.0 (Spec 10036).
5. The skill says "about 1,950 plugins".
6. bayt's tag adds `JO, LB, DZ, TN, IQ, PS, LY, SD, SY, YE`, with a comment naming `BAYT_EXTRA_COUNTRIES`; Spec 10033's row is corrected. A US deployment is unaffected (bayt stays outside).
7. Each bad value warns once per process, keyed `NAME=value`, the Softy pattern (`softy.config.ts:29-36`). Reading at construction would break the per-call `env` tests.
8. The README names the live sources: `experienceRange` (WTTJ, Wellfound, Work at a Startup, Internshala, bdjobs), `companyRating` (Glassdoor), `companyReviewsCount` (no current source), `vacancyCount` (bdjobs). Plan 11 Phase 7 adds Dice to the last.
9. Jooble declares `requiresSearchTerm: true`. List mode then skips it as `empty` with `LIST_MODE_SKIPPED_DETAIL`, and the completeness problem is `keyword_required` (`jobs.service.ts:846-861`), which Assay treats as a warning.

Non-goals: Jooble's pacing and the breaker (Phase 5), landingjobs' fields (Phase L), the CLI's imports of the Q-162 boards (Phase 6).

## 3. Test plan

Each test is shown failing at `5ba9d5383` first:
1. `wire-company-source-tail.spec.ts`: a table that tags `SOUNDRYX` as `countries('PT')` is left unchanged.
2. `plugin-registration.spec.ts`: the unresolved list is `[]`. It passes at HEAD, because every plugin resolves; the red control is a fake plugin id with no `Site`, run once by hand.
3. `plugin-discovery` suite: with `EVER_JOBS_MARKETS=US`, the line counts a registered `request-country` board.
6. `source-markets.spec.ts`: bayt runs for a `JO` market and is outside a `US` one.
7. `source-dice` suite: two calls with one bad value warn once, and a second bad value warns again.
9. `list-mode-source-audit.spec.ts`: `JoobleService` declares `requiresSearchTerm: true`.

Then `test:scripts`, the `packages/plugin` suites, the dice, bayt and jooble suites, `test:core`, the type check and `lint:docs`.

## 4. Records

`docs/UPGRADE_GUIDE.md` 0.10.0 (unreleased): the `Markets:` line and Jooble in list mode. `docs/API_CHANGELOG.md` `[Unreleased]`: Jooble in list mode (a `keyword_required` problem instead of a search). Items 1 to 3, 6 and 7 change fork-only code or fork-added settings, so they need no deviations row. Item 9 changes an upstream plugin, so `deviations.md` gains a row for it. `docs/index.md`, `docs/log.md`.
