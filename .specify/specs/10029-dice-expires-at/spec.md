# Spec 10029 — Dice `expiresAt` from the job page, behind `DICE_SEND_EXPIRES_AT`

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10029 |
| Status       | draft |
| Area         | plugin `source-dice` (`dice.detail.ts`, `dice.constants.ts`), `.env.example`, API response contract with Assay |
| Last updated | 2026-12-08 |

Follows [Spec 10025](../10025-expires-at/spec.md) §3, which left Dice out, and settles [Q-160](../../../docs/questions.md). The detail phase is [Spec 10018](../10018-dice-detail-description/spec.md); its deadline [Spec 10024](../10024-detail-phase-deadline/spec.md). Line references are **read** at `aee2eb1e3`.

## 1. Problem

Dice's job page carries a JSON-LD `validThrough`, which `parseJobPostingLd` already reads (`packages/common/src/utils/jsonld.ts:261`), but `parseDiceDetail` keeps only the description (`packages/plugins/source-dice/src/dice.detail.ts:58-66`), so Dice jobs carry no `expiresAt`. Spec 10025 held it back because only detail-fetched jobs (up to 25 a scrape, cached 7 days) would carry one, and Assay wrote null over a stored `expires_at` whenever a run sent none.

The owner decided on 2026-12-08 (Assay session `ses_daa3e6f21ffeEkYWg1h1j267ji`): Assay will keep a stored `expires_at` when a run sends none (a non-null incoming value always wins; null keeps the stored one, also on a merge takeover; a row differing only by a null expiry is not rewritten). It ships in Assay `v0.3.16` (its task C7, not built yet). Trommel must not send Dice's expiry in production before Assay reports `v0.3.16` live.

## 2. What the captures show

The three dated job pages (`packages/plugins/source-dice/__tests__/fixtures/detail-*.2026-12-07.html`) and the search capture of the same day (`search-fields.2026-12-07.json`), **measured**:

| guid | search `postedDate` | search `modifiedDate` | page `datePosted` | page `validThrough` |
| --- | --- | --- | --- | --- |
| `069d7cdc…` | 2026-11-24T18:41:57Z | 2026-11-24T18:41:57Z | 2026-11-24T18:41:57.000Z | 2026-12-25T18:41:57.000Z |
| `89a13bad…` | 2026-12-08T00:15:14Z | 2026-12-08T00:15:14Z | 2026-12-08T00:15:14.000Z | 2027-01-08T00:15:14.000Z |
| `a055a90a…` | 2026-12-04T23:53:36Z | 2026-12-07T22:46:07Z | 2026-12-04T23:53:36.000Z | 2027-01-07T22:46:07.000Z |

`validThrough` is the posting's last modification plus 31 days, to the second, on all three. It is **not** generated at page load (as SimplifyJobs' is, Spec 10025 §3): the three pages were captured the same day and carry three different instants, each matching its own posting's `modifiedDate` (one from November). It is Dice's listing window: a refreshed posting gets a later one (inferred from `a055a90a`). It is a full ISO instant with `Z`, so `toExpiresAt` keeps it as is.

## 3. Contract

### 3.1 The setting

`DICE_SEND_EXPIRES_AT`, read on each detail phase:

| Value (trimmed, any case) | Effect |
| --- | --- |
| unset, empty, `false` | off: Dice jobs carry no `expiresAt` key, exactly as at `aee2eb1e3` |
| `true` | on: §3.2 |
| anything else | off, with one `warn` naming the variable and the value (as `DICE_MAX_DETAIL_FETCHES` does, `dice.detail.ts:85-87`) |

Default off, so a Trommel release does not depend on Assay's timing. Only `true` and `false` are accepted, so a typo is reported instead of read either way.

### 3.2 On

- `parseDiceDetail` also returns `expiresAt: toExpiresAt(posting.validThrough)` from the same JSON-LD `JobPosting` whose description it keeps, when the converter gives a value; otherwise no key. It parses the expiry whatever the setting, so the cached detail carries it.
- The detail cache (`DiceDetail`) holds the expiry, so a cache hit sets it as a fetch does.
- `applyDetail` sets `job.expiresAt` from the detail when the setting is on and the detail has one. A job whose page was not fetched or cached carries no `expiresAt` key, as a detail without a valid `validThrough` does (absent, empty, not an ISO instant, before 2000 or from the year 9000 on: §2.2 of Spec 10025).
- Off, `applyDetail` sets no `expiresAt` from a fetched or a cached detail.

### 3.3 What follows

- **Assay** (after `v0.3.16`): a Dice row's `expires_at` is set the first time a run fetches or caches its page, and kept by later runs that send none. A later fetch of a refreshed posting sends a later expiry, which wins.
- **A stale cached expiry.** A cached detail keeps the expiry it was fetched with for up to 7 days. A posting refreshed on Dice inside that window is sent with its old expiry until the entry expires; if the old expiry passes first, Assay shows "Expired" on a live posting for at most the cache's remaining days. Accepted: the window is 31 days and the cache 7, so this needs a page fetched within 7 days of its expiry and refreshed after. Not handled.
- Nothing in Trommel reads `expiresAt` (Spec 10025 §2.1), so sort, dedup and ids are unchanged.

## 4. Non-goals

- Turning it on in production. That waits for Assay `v0.3.16` live (later step, plan §"Later").
- An expiry for Dice jobs whose page is not fetched: computing `modifiedDate + 31 days` from the search API is inferred from three pages, not a field Dice sends.
- Refreshing a cached detail when the search's `modifiedDate` is newer.
- Assay's change (C7) and its measurement (gate G12).

## 5. Contracts

- Env: `DICE_SEND_EXPIRES_AT` (`true`/`false`, default `false`).
- `source-dice`: `DiceDetail.expiresAt?: string`; `diceSendExpiresAt(env?)`; constant `DICE_SEND_EXPIRES_AT_ENV`.
- REST JSON and NDJSON: with the setting on, `expiresAt` on Dice jobs whose page was fetched or cached and carried a valid `validThrough`. Off: unchanged.

## 6. Test plan

No live host; the dated fixtures only.

- `__tests__/dice.detail.spec.ts`: `parseDiceDetail` reads `expiresAt: '2027-01-08T00:15:14.000Z'` from `detail-89a13bad`, `'2026-12-25T18:41:57.000Z'` from `detail-069d7cdc` and `'2027-01-07T22:46:07.000Z'` from `detail-a055a90a`; a page with `validThrough` removed, `''`, `'soon'` or `'9999-12-31'` has no `expiresAt` key and keeps its description. `diceSendExpiresAt`: unset, `''`, `false`, `FALSE` → off; `true`, ` True ` → on; `yes`, `1`, `on` → off with a warning naming `DICE_SEND_EXPIRES_AT`.
- `__tests__/dice.service.spec.ts`: off (unset) → no fetched job has an `expiresAt` key; on → the fetched jobs carry `'2027-01-08T00:15:14.000Z'` and the unfetched ones no key; on, a second scrape at `board` depth (no fetch) applies it from the cache; a page without `validThrough` → no key; a cache filled with the setting off sends it after the setting is turned on (the cache holds it either way); `DICE_SEND_EXPIRES_AT=false` with a cached detail → no key.
- The new tests fail at `aee2eb1e3` plus the spec commit (shown in the implementation's report).
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, the Dice suites. `apps/api` and `@ever-jobs/common` are not changed, so `test:core` is not run.

## 7. Records

- `docs/questions.md` Q-160: the owner's decision and the order.
- `docs/API_CHANGELOG.md` `[Unreleased]`: `expiresAt` from Dice behind the setting, off by default.
- `docs/UPGRADE_GUIDE.md` Unreleased: the variable, and that it stays off until Assay `v0.3.16` is live.
- `.env.example`: the variable under the Dice block.
- `docs/upstream-review/deviations.md` row 86 (`source-dice`) names the expiry and the setting.
- Later (after Assay reports `v0.3.16` live): turn it on in production; then flip the default to on, or remove the setting, in a small spec.
