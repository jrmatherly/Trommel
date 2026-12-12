# Spec 10067 — Greenhouse company plugins delegate to the shared plugin

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10067 |
| Status       | done |
| Area         | `packages/plugins/source-ats-greenhouse`; 806 `packages/plugins/source-company-*` packages; `source-company-stripe/__tests__`; `scripts/` (snapshot, codemod, generator, old scaffolder); `.claude/skills/new-source-plugin/SKILL.md`; docs |
| Last updated | 2026-12-11 |

Plan 16 P7 ([plan](../../../docs/plans/completed/2026-12-11-plan-16-after-0-13-2.md), findings F20 to F22, decisions D2 and O2). Counts re-measured at `421500861` on 2026-12-11 with `rg`: 807 `source-company-*` services name `api.greenhouse.io` and none of them calls `getScraper(`; 26 other company services delegate to `Site.GREENHOUSE`.

## 1. Problem

1. **F20: 807 company plugins hand-roll the Greenhouse board API.** Each fetches `https://api.greenhouse.io/v1/boards/<slug>/jobs?content=true` itself and maps the jobs with its own copy of the mapping. 806 set `datePosted` from `updated_at` (the shared plugin reads `first_published ?? updated_at`); 26 strip tags without decoding entities (affirm, airbnb, anthropic, asana, block, cloudflare, coinbase, databricks, datadog, discord, doordash, dropbox, figma, gitlab, instacart, lyft, mongodb, pinterest, plaid, reddit, robinhood, roblox, stripe, twilio, twitch, vercel), so their descriptions carry entity-escaped markup. Fixes to the shared plugin (`source-ats-greenhouse`) never reach them. The audit found 59 shape clusters among them.
2. **F21: the shared plugin does not trim `title` or `department`** (`greenhouse.service.ts`, `title` and `department` in `processJob` and `processHarvestJob`). That accounts for 779 title and 177 department differences between the copies and the shared plugin.
3. **F22: the old scaffolder still emits the hand-rolled shape.** `scripts/scaffold-company-source.ts` (Greenhouse only) writes it, and `.claude/skills/new-source-plugin/SKILL.md` points at it. The delegating generator is `scripts/scaffold-ats-delegate-company-source.ts`.
4. **O2: the host.** Greenhouse's Job Board API docs name only `boards-api.greenhouse.io`; the code calls `api.greenhouse.io`.

## 2. Scope

1. **Trims (Task 1).** The shared plugin trims `title` and the first department's `name`, on the board and the Harvest paths; an empty or whitespace-only department is `null`, and a whitespace-only title drops the job as an empty title does today (it was kept with a blank title).
2. **Identity snapshot (Task 2).** `source-company-stripe` gets a synthetic fixture and a service spec (success and diagnostic) and leaves `noServiceSpec`. `scripts/greenhouse-identity-snapshot.ts` runs each of the 806 plugins' current service on its own fixture through a stubbed `HttpClient.prototype.get` and writes `scripts/seeds/greenhouse-identity-snapshot.json`, shaped `Record<pluginKey, { url; rows: Array<{ id; site; jobUrl }> }>`, keys and rows sorted, where `url` is the one board URL the plugin requested (a plugin that makes other than one request fails). `--check` compares and writes nothing. `scripts/__tests__/greenhouse-identity.spec.ts` asserts every key's rows against the current code, before and after the rewrite, and that there are 806 keys. This commit precedes any rewrite.
3. **Codemod (Task 3).**
   - `scripts/scaffold-company-source.ts` and its spec are deleted, with whatever only they serve; the skill names the delegating generator.
   - The delegating generator gains a converted-plugin mode: an optional `converted: { docComment }` on the descriptor keeps the plugin's own doc comment, emits no `description` tag and no `segment=` assertion, and does not need `segment`, `industry`, `hq`, `jobCount`, `verifiedAt` or `listings`. An unconverted descriptor's output is byte-identical to today's.
   - `scripts/codemod-greenhouse-delegate.ts` (dry run by default, `--write` applies) extracts each plugin's literals, accepts it only when its normalised source hash is in `scripts/seeds/greenhouse-codemod-shapes.json` (each entry read and described before it is added), regenerates the service and spec under their existing file names, converts the fixture to `<key>-boards.json` (old body unchanged under its board URL), and leaves `package.json`, `tsconfig.json`, `index.ts`, the module and the five wiring files alone. Any unknown shape stops the run before a write. It refuses stratolaunch by name and skips a plugin that already delegates. A second run is a no-op.
4. **Host (Task 4).** `GREENHOUSE_API_URL` becomes `https://boards-api.greenhouse.io/v1/boards`; the generator's Greenhouse URL and every `<key>-boards.json` key follow, in one commit that one revert undoes.

## 3. Non-goals

- `source-company-stratolaunch`: it resolves its board and reads `first_published` and metadata itself, and keeps its own client and host.
- The other ATS families (758 company plugins already delegate to them, 784 delegating in all; `source-company-openai` hand-rolls Ashby without these defects).
- `pay_transparency` single-job calls; pagination (the board API has none).
- Any change to the wiring files, the `Site` values or a plugin's metadata.
- A live request to Greenhouse.

## 4. Contracts

What changes for the 806 plugins' output, measured on their committed fixtures (2,265 jobs) by loading old and new side by side (review of Task 3, 2026-12-11):
- `id`, `site` and `jobUrl`: no change, and each plugin requests the same board URL. The snapshot test proves it for every fixture job. Every fixture job carries `absolute_url`; without one, the `jobUrl` fallback is now the shared plugin's `https://boards.greenhouse.io/<slug>/jobs/<id>` for all 806 (769 used `job-boards.greenhouse.io`, 37 a custom fallback).
- `@SourcePlugin` metadata (site, name, category, companyDomains) and class names: no change (an absent `companyDomains` is now `[]`, which the registry reads the same).
- `datePosted`: date only (was a timestamp) on all 2,265, and the first publication date where the board sends one.
- `companyName` is always the plugin's name (26 fixture jobs change, such as "AccuWeather Careers" to "AccuWeather"; a live board whose `company_name` differs changes too).
- `description`: 229 change (entity decoding for the 26 plugins named in §1.1, paragraphs kept). `descriptionFormat: html` now returns HTML; the old services always stripped tags.
- Every job gains `atsId` and `atsType: 'greenhouse'`. `atsType` sets `isFromAts` in the API's legitimacy scoring (`apps/api/src/jobs/jobs.controller.ts`, `enrichLegitimacy`), as it already does for the 26 earlier delegates.
- `workFromHomeType` appears on 639 jobs and `offices` on 146; 19 locations and 4 remote flags change; 3 jobs gain compensation; 1 department changes.
- **Dropped by delegation:** the `searchTerm` substring filter and the `input.location` filter (no delegating ATS plugin has them), the per-plugin `jobUrl` fallbacks, the 30 s timeout (the 60 s default applies), and the default `resultsWanted` of 50 (the shared plugin's 100).
- **Gained by delegation, as in every delegate:** a job whose id repeats within a board is dropped; `caCert` is forwarded; credentials are never forwarded; with `GREENHOUSE_API_KEY` and `GREENHOUSE_HARVEST_BOARD` naming one of these boards, that plugin reads the Harvest API (Harvest job ids).
- The shared plugin's `title` and `department` are trimmed, for every Greenhouse caller (Task 1).
- After Task 4 every Greenhouse board request goes to `boards-api.greenhouse.io`; `BUILTIN_HOST_POLICIES` already holds both hosts.

The audit's figures (2,318 jobs, 56 with compensation, about 35 custom fallbacks) do not reproduce on the committed fixtures; the measured ones above replace them. No API or DTO shape changes. Assay sees these only with its full sync on (off in production since 2026-12-04).

## 5. Test plan

- Task 1, red first: a job with `title: '  Staff Engineer \n'` and `departments: [{ name: ' Platform ' }]` gives `'Staff Engineer'` and `'Platform'`; a whitespace-only department gives `null`. Then the shared plugin's suites and the 26 delegating plugins.
- Task 2: stripe's spec; the snapshot script over 806 plugins (2,265 rows, every job in their fixtures; every `id` with its plugin's prefix; one request each); the identity spec green on the old code, run time logged.
- Task 3, red first: the generator's converted-mode cases and a byte-identical unconverted snapshot; the codemod cases on fixture trees (known shape, unknown shape throws and writes nothing, already-delegating skipped, stratolaunch refused, idempotent, fixture body preserved, generated spec passes). Dry run `806 to rewrite, 26 already delegate, 1 refused (stratolaunch), 0 unknown shape`; after `--write` the identity spec, `test:scripts`, the type check, a local slice `source-company-[a-c]` and the 26.
- Task 4, red first: the shared plugin requests `https://boards-api.greenhouse.io/v1/boards/`. Then the identity spec, the slice and `test:scripts`.
- Reviews: `plugin-reviewer` and a second reviewer on another model per task; for Task 3, the codemod, the shape list and 20 rewritten plugins across shapes, the 26 non-decoding ones included.
