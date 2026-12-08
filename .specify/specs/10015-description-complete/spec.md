# Spec 10015 — Say whether a description is the posting's full text

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10015 |
| Status       | done |
| Area         | `@ever-jobs/models` (`JobPostDto`, `ScraperInputDto`), API response contract with Assay |
| Last updated | 2026-12-07 |

Plan 8 Phase 0 ([`docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md`](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md)); owner decision D4 in [Q-155](../../../docs/questions.md); findings F18 and F19 in [`docs/plans/2026-12-07-description-skills-findings.md`](../../../docs/plans/2026-12-07-description-skills-findings.md). Figures are labelled **read** (from code, with the place) or **measured**.

## 1. Problem

Plan 8's later phases give four boards (Dice, Wellfound, SimplifyJobs, JobsByLevel) a full description fetched from each job's own page; BuiltIn sends its card summary, marked `false`. Those fetches are capped per scrape and cached only in process memory, so a later scrape of the same job can send a snippet (Dice's 500-char summary) or no description at all.

- Assay overwrites `description` with whatever arrives, null included (F18, read: `assay/packages/triggers/src/ingest/job-store.ts:309-329,441-456`; `map-job.ts:39`). JobsByLevel rows were rewritten in 2.6 days: 2,190 of 4,155 without a description and 129 of 137 with one (measured), which fits description flips.
- Trommel cannot keep the text stable alone. Postings are first seen at a median age of about 16 to 52 days, and trommel-api restarted 6 times in about 37 hours on 2026-12-05/06 (F19, measured), so a process cache with a 7-day TTL rarely lives long enough. Trommel's Redis caches whole search responses only (`apps/api/src/cache/cache.module.ts:52-74`, read).

Assay can keep a full description it already holds, but only if it can tell a full text from a snippet. Today nothing in the response says which one it got.

## 2. Contract

`JobPostDto` gains one optional field, next to `description`:

```ts
descriptionComplete?: boolean | null;
```

| Value | Meaning |
| --- | --- |
| `true` | `description` is the posting's full text (in the requested `descriptionFormat`). |
| `false` | `description` is a non-empty snippet, summary or card text: part of the posting only. |
| unset (absent or `null`) | `description` is null, or the plugin does not know whether its text is complete. |

The field is additive. It appears in REST JSON and NDJSON responses (both serialise the DTO with `JSON.stringify`); a job whose plugin does not set it carries no `descriptionComplete` key. GraphQL's `JobPostGql` is unchanged. No plugin sets the field in this spec; Phases A to F of plan 8 set it per board, each in its own spec. `normalizeJobPost` (`packages/common/src/utils/job-post-normalize.ts`, read) copies every field it does not clean, so the flag passes through it unchanged.

The `descriptionDepth` request field's description names the plugins that honour it after plan 8: Tesla and Softy today, and Dice, Wellfound, SimplifyJobs and JobsByLevel, where unset means `detail-25`.

## 3. Fields Trommel derives from the description

A consumer that keeps a stored description must keep what Trommel derived from it too, or the kept row mixes a full description with values computed from a snippet:

- **`careerLevel`.** The classifier reads the first 3,000 visible characters of the description (`MAX_DESCRIPTION_CHARS`, `packages/plugins/career-level-classifier/src/career-level.rules.ts:21`, read). The description decides only when the title and the structured fields (`jobType`, `employmentType`, `jobLevel`, `experienceRange`) are silent, so a snippet can change the verdict or its confidence. Assay stores it as `job_level` through `resolveJobLevel` (`assay/packages/triggers/src/map-job.ts:46,67`, read).
- **The exclusion filters** `excludeKeywords` and `excludePresets` (Spec 1700, `packages/common/src/utils/job-exclusion.ts`, read) match the title and the description, so a job a full text would drop can pass on a snippet. They are request filters: they drop jobs from the response and change no stored field. Assay sends neither today (read: no match under `assay/packages`).
- **`skills`, `workFromHomeType` and `isRemote`** are not derived by Trommel, but Phases A to E fill them from the same detail page as the full description, so they arrive with it and are missing when it is.

## 4. Assay's rule (plan 8 Phase H item 1, for the Assay session to copy)

Before any of plan 8's Phases A, C, D or E reaches a deployed Trommel, Assay:

1. Reads `descriptionComplete` and stores it in its own column.
2. When the stored description was complete and the incoming one is not marked `true`, keeps the stored description, `skills`, `workMode`, `isRemote` and `job_level`. When the incoming description is blank, any level the incoming posting resolves still wins (`careerLevel` first, then `jobLevel`): with no description, the classifier decides from the title and the structured fields only, so the level cannot come from description text. Aligned with Assay `v0.3.12` (2026-12-07), which built it that way.
3. Never overwrites a description with null or an empty string.
4. Feeds the kept values to `contentChanged`, and skips its `raw_data->'careerLevel'` comparison while the text is kept (Trommel derives the career level from the description, §3, and `upsertSet` replaces `raw_data` whole).
5. Guards a merge takeover the same way (the owner's decision 4 in Assay's description-guard plan).

A kept row keeps its old work mode even when Dice's or BuiltIn's structured `workFromHomeType` changes, until a complete text arrives: accepted. An older Assay ignores the field, so this spec is safe to deploy alone (plan 8, "Order").

Contract check (washplant `CLAUDE.md`, "The one contract between them"): Assay's `packages/jobs-api/src/types.ts` gains the field (Assay description-guard Task 1); `stream.ts` and `ndjson.ts` pass the job object through and need no change.

### 4.1 As built in Assay `v0.3.12` (commit `6372a99`, reported 2026-12-07)

Assay stores the flag in `jobs.description_complete`; a blank description is stored as null with a null flag. A complete stored text survives an incoming snippet or blank, with its flag, skills, work mode, `is_remote` and `job_level`, and the row counts as unchanged. Under a blank incoming description, non-empty incoming skills, a work mode not derived as unknown, and a resolved level still win. Merge takeovers are guarded. Existing rows start with a null flag, so a snippet marked `false` still replaces their text until a `true` arrives. Known gap (Assay follow-up): a complete text from another source cannot take over an owner holding a snippet until the 14-day takeover window passes.

**Rollback.** A Trommel release that stops sending `descriptionComplete` leaves rows already marked `true` frozen (text, skills, work mode, level) until a `true` arrives again. Tell the Assay session before any such rollback; its plan documents the reset (`description_complete` set to null).

## 5. Non-goals

- No plugin sets the flag here; each board's spec does.
- No GraphQL field.
- No change to how Trommel caches or stores descriptions (F19: stability comes from Assay's upsert).
- No validation decorator: `JobPostDto` is a response type and carries none.

## 6. Test plan

- `packages/models/__tests__/job-post-description-complete.spec.ts`: `new JobPostDto({ description: 'x', descriptionComplete: true })` keeps the flag; `JSON.stringify` of a DTO built without it has no `descriptionComplete` key.
- `packages/common/__tests__/job-post-normalize.spec.ts`: `normalizeJobPost` keeps `descriptionComplete: false`.
- The type check fails on `descriptionComplete` (an excess property) before the field exists and passes after. The Jest tests pass before the field too (SWC does not type-check); they pin the behaviour.
