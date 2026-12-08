# Spec 10034 — decode HTML entities once in short job fields

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10034 |
| Status       | done |
| Area         | root `package.json` (`entities`), `jest.config.js`, `packages/common` (`utils/html-utils.ts`, `utils/job-post-normalize.ts`), docs |
| Last updated | 2026-12-08 |

Plan 10 Phase 4, decisions H1 to H3 ([plan](../../../docs/plans/completed/2026-12-08-plan-10-markets-and-locations.md)). Asked for by the Assay session (its open-decisions Task C1 Step 6; evidence in `assay/docs/superpowers/research/2026-12-08-open-decisions/job-data.md` §1). Line references are **read** at `9316a2aa9`. Ships in 0.9.0.

## 1. Problem

Titles, company names and location parts reach clients with HTML entities in them ("R&amp;D Engineer", "Caf&eacute;"), because many plugins copy them from HTML or XML without decoding. The shared helper `decodeHtmlEntities` (`packages/common/src/utils/html-utils.ts:28`, 792 files call it) has three faults: it runs one replace per entity with `&amp;` first, so `&amp;lt;` becomes `<`; its table lacks `&eacute;`, `&reg;`, `&trade;` and most named entities; and it builds characters with `String.fromCharCode`, which breaks code points above U+FFFF (`&#128512;`).

## 2. Decisions

### 2.1 `entities` 9

`decodeHTMLStrict` from `entities` 9.0.0 (current stable, released 2026-10-29), a direct dependency in the root `package.json`, where every runtime dependency lives: `packages/common/package.json` has no `dependencies`, the image installs the root manifests only (`Dockerfile:35-38`, then `npm prune --omit=dev --workspaces=false` at `:58`), and webpack bundles only `@ever-jobs/*` (`webpack.config.js:20-23`). `entities` 9 is ESM-only: Node 26 loads it from CommonJS (measured), Jest 30 does not, so it joins the transform exception `jest.config.js` already has for `uuid` (`:2023-2030`). Its top-level `types` (`./dist/index.d.ts`) suits `moduleResolution: "node"`. The strict decoder needs the `;`, as today's helper does, so "Sales&copywriter" stays as written (`decodeHTML` would give "Sales©writer", measured).

### 2.2 `decodeHtmlEntities` keeps two passes

It calls `decodeHTMLStrict` until the text stops changing, at most twice. Not a single pass: 780 Greenhouse company boards build descriptions as `stripHtmlTags(decodeHtmlEntities(listing.content))`, Greenhouse's `content` is escaped once more than the page, and 42 fixture files hold double-escaped entities (`ACOG&amp;rsquo;s`); one pass would leave `ACOG&rsquo;s` as text, two give `ACOG’s`, today's output (measured). The name and signature stay. Names become case-sensitive (`&AMP;` still decodes, as HTML defines it; `&Amp;` does not), and the full HTML table and every code point decode.

### 2.3 `normalizeJobPost` decodes the short fields once

Once, with `decodeHTMLStrict`, before whitespace is cleaned: `title` and `companyName` (`job-post-normalize.ts:110`); `name`, `text`, `city`, `state` and `streetAddress` of `location`, `locations` and `offices` (`:113`); `companyIndustry`, `department` and `team`. Never `description` or `companyDescription`. It runs at `jobs.service.ts:1317`, before `dedupKey` is set (`jobs.aggregator.ts:946`), so the key of a job whose title or company held an entity changes once. A field a plugin already decoded changes again only if the decoded text still holds an entity (written `&amp;amp;` at the source); accepted.

## 3. Non-goals

Descriptions (their own HTML or Markdown pipeline); a rewrite of the 792 callers.

## 4. Deployment

No setting. Results cached before the deploy keep undecoded fields until `CACHE_EXPIRY`; plan 10 Phase R flushes the search cache at the 0.9.0 deploy. Assay decodes on its side too (its `v0.3.16`), so either order is safe.

## 5. Contracts

`JobPostDto` shape unchanged; its short text fields arrive decoded. `dedupKey`/`canonicalJobId` change once for a job whose title, company or location held an entity.

## 6. Test plan

Shown failing on `9316a2aa9` first.

- The module loads under Jest (the first test to fail).
- `normalizeJobPost`: a title with `&amp;lt;` gives `&lt;` (one pass); "Sales&copywriter" stays; `&eacute;`, `&reg;`, `&trade;` and `&#128512;` decode in a title; a company name, a location city and an office city decode; `department` decodes; a description keeps its entities.
- `decodeHtmlEntities`: `stripHtmlTags(decodeHtmlEntities('ACOG&amp;rsquo;s'))` is `ACOG’s`; `&AMP;` decodes and `&Amp;` stays; `&#128512;` is one emoji.
- One Greenhouse company fixture's description unchanged (its suite).
- The 780 Greenhouse company suites and the other callers of `decodeHtmlEntities`, in slices; `npm run test:core`.
- The built API bundle resolves `entities` to the root `entities@9`.

## 7. Records

The dependency in `docs/log.md` (AGENTS.md §2.5) and the lockfile row in `docs/upstream-review/deviations.md`; `docs/API_CHANGELOG.md` and `docs/UPGRADE_GUIDE.md` (0.9.0, unreleased); deviations rows for `html-utils.ts` and `job-post-normalize.ts`; `docs/index.md`, `docs/log.md`.
