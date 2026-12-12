# Spec 10043 — Dice copies and `postingFingerprint`

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10043 |
| Status       | done |
| Area         | `source-dice` (search loop, fields, `dice.fingerprint.ts`), `packages/models` (`JobPostDto.postingFingerprint`), `tool_manifest.json`, docs |
| Last updated | 2026-12-08 |

Plan 11 Phase 7, decision F1 ([plan](../../../docs/plans/completed/2026-12-08-plan-11-after-0-9-0.md); evidence in [findings](../../../docs/plans/completed/2026-12-08-plan-11-findings.md) §8); Q-164. Agreed by Assay on 2026-12-08. Line references are **read** at `2e4fa4760`.

## 1. Problem

Assay stores one row per Dice id. Dice lists some postings several times: a staffing account posts the same job repeatedly, and reposts get new ids. Dice's API has no field that links them. Merging on company, title and location would join real sibling roles (Q-151).

## 2. Decisions

- **Field.** `JobPostDto.postingFingerprint?: string`, documented on the DTO and in `tool_manifest.json`: `v1:<sha256 hex>`; equal values from the same site are the same posting; never compared across versions; absent, never empty, when not computed.
- **Inputs and normalisation.** The search API's `clientBrandId` (else `company:<companyName>`, so two companies' identical postings never fold together), `title`, `jobLocation.displayName`, `employmentType`, `salary` and `summary`. Each is trimmed, its whitespace runs collapsed to one space, and lower-cased; a missing one is empty. They are joined by U+001F and hashed. It is computed from the raw search job, because `clientBrandId` is not on the DTO, and never from the job page, so the detail phase changes nothing.
- **Folding.** Jobs with equal fingerprints in one scrape become one job with `vacancyCount` = the copies (only when there are several). The kept copy is the earliest `postedDate` (else `modifiedDate`; a missing date sorts last), then the smallest `id` compared as a string. Folding happens inside the paging loop, so a search returns `resultsWanted` jobs when the API has enough, still capped by `maxPages` (`ceil(resultsWanted / 20) + 1`: a search with many copies can return fewer, which the live sample's one group in 200 jobs makes rare), and before the detail phase, so copies cost no job-page requests.
- **Limit.** A stable kept id holds only among the copies one search sees. A group split by a page boundary or seen by different keyword searches can keep a different id; Assay's takeover on the fingerprint absorbs that at the cost of a write.
- **Fields asked.** `clientBrandId` joins `DICE_SEARCH_FIELDS` and `DiceApiJob`.
- **Switch.** `DICE_FOLD_COPIES` (default on, like `DICE_SEND_EXPIRES_AT`); `false` turns off folding and the fingerprint, because a false match would merge rows in Assay that Trommel cannot undo. Any other value warns once and reads as on.
- **Fallbacks.** The HTML and browser fallbacks send no fingerprint: only the API path computes it (plan ruling: no HTML card fixture exists to test it, and the fallbacks cannot reach the function).
- **Surfaces.** `tool_manifest.json` documents both fields. The MCP results and the CLI CSV are unchanged: a hash is of no use to a reader or a spreadsheet, and neither field was ever a CSV column.
- **Contract.** Additive and optional. Assay's schema keeps unknown fields (`passthrough`, `assay/packages/jobs-api/src/types.ts:181-209`). Dedup and both response shapes copy every field (`JobPostDto` constructor, `jobs.aggregator.ts`, NDJSON `JSON.stringify`).

## 3. Measurement

Two live searches on 2026-12-08 at 21:09 UTC (robots.txt answered 403, read as allow-all; Trommel User-Agent; one request each, `pageSize=100`, with `clientBrandId` asked): every job carried `clientBrandId`.

| Search | Jobs | Fingerprint groups (rows) | Company + title + location groups (rows) |
| --- | --- | --- | --- |
| "software engineer" | 100 | 0 | 4 (8) |
| "java developer" | 100 | 1 (6) | 5 (14) |

The one fingerprint group is Genesis10's "Java Developer with Python - Onsite": six ids posted 35 s apart with the same account, salary, type and summary. That is a true copy, so there is no false match. Company + title + location would have merged eight more groups whose summaries differ. The second search is trimmed to `__tests__/fixtures/search-copies.2026-12-08.json` (the six copies, one sibling pair, two others; summaries cut at 400 characters).

## 4. Test plan

In the Dice suite, from the fixture: the six copies give one job with `vacancyCount` 6 while the siblings stay apart; the kept id is the same in either API order; every job's fingerprint matches `^v1:[0-9a-f]{64}$`, ignores case and spacing, and equals the raw job's after the detail phase; one job page per folded job; `resultsWanted` jobs when copies fold on page 1; `DICE_FOLD_COPIES=false` keeps every copy and sends no fingerprint. With the fold disabled by hand, four of these fail. The suite's `apiJobs` helper gives each built job its own `clientBrandId`, since identical built jobs are copies under this rule.

## 5. Records

`docs/API_CHANGELOG.md` `[Unreleased]`, `docs/UPGRADE_GUIDE.md` 0.10.0, `README.md` (`vacancyCount`), Q-164, a deviations row, `docs/index.md`, `docs/log.md`; the field definition goes to Assay's newest session.
