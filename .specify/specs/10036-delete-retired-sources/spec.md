# Spec 10036 — delete naukri, joinrise and echojobs

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10036 |
| Status       | done |
| Area         | the three plugin packages, the four registration files, `apps/cli`, `apps/mcp`, `packages/plugins/merge-default`, `packages/common` (`exceptions`), `packages/plugin` (`RETIREMENTS`), tests, docs |
| Last updated | 2026-12-08 |

Plan 10 Phase 6, decision C2 ([plan](../../../docs/plans/completed/2026-12-08-plan-10-markets-and-locations.md)); plan 9 E1 promised it for 0.9.0. Line references are **read** at `89584f6a9`.

## 1. Problem

Spec 10022 retired naukri, joinrise and echojobs in 0.8.0 with removal target 0.9.0 (Q-159). Their code, `Site` values and registrations are dead weight.

## 2. Decisions

What goes: the packages `packages/plugins/source-naukri`, `source-joinrise`, `source-echojobs`; their `Site` values (`site.enum.ts`); their lines in `packages/plugins/index.ts`, `tsconfig.base.json` and `jest.config.js`; their imports in `apps/cli/src/cli.module.ts`; their entries in `packages/plugins/merge-default/src/site-category-defaults.ts`; `NaukriException` (`packages/common/src/exceptions/scraper-exceptions.ts`, used only by naukri) and the naukri mention in `job-post.dto.ts`'s comment; the `NAUKRI_*` lines of `.env.example`; their `RETIREMENTS` entries; their lines in `scripts/__tests__/fixtures/plugin-rules-baseline.json`; the generated MCP ids (regenerated). Tests that used naukri as their retired example use drupaljobs (retired by Spec 10035); the two that imported `NaukriService` (`list-mode-source-audit.spec.ts`, `plugin-request-gaps.spec.ts`) drop it.

Removing the `Site` values is breaking for a REST or GraphQL client that names them: a 400 from `@IsEnum` (REST) or an enum error (GraphQL) instead of a `not_registered` row. Assay sends none, but its `SiteEnum` lists `"naukri"` (`assay/packages/jobs-api/src/types.ts:10`); Phase R's note asks it to drop that.

What stays, on purpose: history (specs, plans, `docs/log.md`, the archive) and these mentions: `source-ats-zwayam` (Naukri.com is a Zwayam customer), `CHANGELOG.md`, `docs/API_CHANGELOG.md`, `docs/UPGRADE_GUIDE.md`, `docs/questions.md`, `docs/upstream-review/deviations.md`, `docs/CRAWL_POLICY.md`, `docs/PRD_NEW_JOB_SOURCES.md`, `docs/ROADMAP.md`, `docs/index.md`, and the README's "Retired sources" paragraph, updated to say they were deleted.

## 3. Test plan

Shown failing on `89584f6a9` first: `ScraperInputDto` validation rejects `siteType: ["naukri"]`, `["joinrise"]` and `["echojobs"]`. Then the registration, MCP-source and retired-source tests pass; type check; `test:core`; `test:scripts`; the grep finds only the mentions §2 keeps.

## 4. Records

`docs/UPGRADE_GUIDE.md` and `docs/API_CHANGELOG.md` (0.9.0, breaking, REST and GraphQL); the deviations row for the retired list and a row for the deleted upstream plugins; plan 9's Phase L item ticked; `docs/index.md`, `docs/log.md`.
