# Spec 10050 — sources that need a company input are not run without one

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10050 |
| Status       | done |
| Area         | `packages/plugin` (manifest, config), `apps/api/src/jobs/jobs.service.ts`, `apps/api/src/jobs/source-log-level.ts`, `source-jsonld`, `source-notion-pages`, `tool_manifest.json` |
| Last updated | 2026-12-09 |

Plan 12 Phase 2, decision J1 ([plan](../../../docs/plans/completed/2026-12-09-plan-12-after-0-11-0.md); evidence in [findings](../../../docs/plans/completed/2026-12-09-plan-12-findings.md) §1). Line references are **read** at `cfda4593a`.

## 1. Problem

- `source-jsonld` (`category: 'job-board'`) reads only `companyUrl`; `source-notion-pages` (`category: 'company'`) needs a Notion page id in `companySlug` or `companyUrl`. A category or default search sends neither, so both log a WARN and return an empty list with no diagnostic (`jsonld.service.ts:51-55`, `notion.service.ts:56-61`).
- Every Assay keyword run selects jsonld, and every full run selects both. Their rows read `empty`, which says "searched, nothing found". That is false: they never searched.
- A search that names one of them without the input gets the same false `empty`. The MCP server can name jsonld (`apps/mcp/src/source-ids.generated.ts`) and sends no `companyUrl`.

## 2. Decisions

- **Manifest:** `IPluginMetadata.requiresInput?: ReadonlyArray<'companyUrl' | 'companySlug'>`, read as any-of. jsonld declares `['companyUrl']`, notion-pages `['companySlug', 'companyUrl']`.
- **Check:** `hasRequiredInput(meta, input)` in `packages/plugin/src/config/required-input.ts`: true when the plugin declares none, or the request carries a non-blank value for at least one. `JobsService`'s site loop checks it right after the credentials check (Spec 10040).
- **Category or default selection without the input:** the plugin is skipped silently, as Spec 10040 skips a keyed source: no scrape, no row. An unnamed search that sends only `companySlug` selects ATS sources (`jobs.service.ts:805-807`), so on an unnamed search notion-pages runs only with a `companyUrl`; its `companySlug` matters when it is named (final review).
- **`act on:`** in the `Search outcome:` summary leaves caller-input rows out (final review).
- **Named site without the input:** the plugin runs and returns a `bad_input` diagnostic whose detail is `missingInputDetail(inputs)`: `companyUrl required` for jsonld, `companySlug or companyUrl required` for notion-pages. Both plugins drop their own "No companyUrl …" warn, since the diagnostic says it.
- **Its log level:** a caller's missing input is not something an operator can fix, so the row logs at warn, not error. `bad_input`'s entry in Spec 10044's map becomes a function, as `fetch_error`'s already is: warn when `isCallerInputRow(row)`, else error. `isCallerInputRow` is exported beside the map, keyed on the set `CALLER_INPUT_DETAILS` of missing-input details, so plan 12 E1 can add its rows to the same rule.
- **An input without a usable target:** notion-pages given a `companySlug` or `companyUrl` that holds no Notion page id (for example a category search that carries some other `companyUrl`) returns `empty` with detail `no Notion page id in companySlug or companyUrl`. It is not `bad_input`, so a category search never gains a failed row from it.
- **Where it shows:** there is no endpoint that lists sources with their manifest (`/api/sources` has only `health`, the circuit routes and `:site/crawl-policy`). `tool_manifest.json`'s `companyUrl` and `siteCategories` descriptions say it, and `docs/API_CHANGELOG.md` records it.
- **MCP (optional in the plan):** not done. The MCP server would only warn before sending; the named search already returns a `bad_input` row that says what is missing. Revisit if an MCP caller asks.

### Contract

- A category or default search lists one or two fewer `perSource` rows, and the stream's progress `sourcesTotal` drops by one or two.
- `problemSources`, `complete` and `sourcesFailed` are unchanged for a category search: neither plugin was in them.
- A search naming either plugin without its input gets `bad_input` (a failed reason) where it got `empty`, so it is in `problemSources` and `sourcesFailed`, and a single-source search of it is not cached (`failedSingleSourceReason`).
- Assay's sync names neither plugin and sends neither field, so its end line is unchanged. A note to Assay says so.

## 3. Non-goals

- Recategorising either plugin (it would mislabel both, and move the warning to every `companySlug` search; findings §1 option A).
- Any other plugin: the survey found only these two in Assay's categories (findings §1 §3).
- The 447 warn-and-empty paths (Q-166).

## 4. Test plan

Shown failing at `cfda4593a` first:
- `required-input`: `hasRequiredInput` with no declaration, with none of the inputs, with blank values, with one of them; `missingInputDetail`; `isCallerInputRow`.
- `jobs.service` selection: a category search without either input runs neither plugin and lists no row for them; a category search with `companyUrl` runs both; a search naming jsonld without `companyUrl` runs it and its `bad_input` row is in `problemSources`.
- jsonld and notion-pages: no input gives `bad_input` with the detail and no warn; notion-pages with an input that holds no page id gives `empty` with its detail.
- `source-log-level`: `bad_input` with a caller-input detail logs at warn; any other `bad_input` at error.
- The plugin-rules baseline loses both `noDiagnostic` entries.

Then `test:core`, `test:scripts`, the `packages/plugin` suites, the two plugins' suites, the plugin slices the manifest type reaches (or named as left to CI), the type check and `lint:docs`.

## 5. Records

`docs/API_CHANGELOG.md` `[Unreleased]`, `docs/UPGRADE_GUIDE.md` 0.12.0 (unreleased), `tool_manifest.json`, one `deviations.md` row (the manifest field, the selection skip, the level rule and both plugins change upstream code), `docs/index.md`, `docs/log.md`, the note to Assay.
