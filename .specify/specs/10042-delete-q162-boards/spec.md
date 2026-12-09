# Spec 10042 — delete the boards Q-162 retired

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10042 |
| Status       | done |
| Area         | the four plugin packages, the registration files, `apps/cli`, `packages/plugins/merge-default`, `packages/plugin` (`RETIREMENTS`), tests, docs |
| Last updated | 2026-12-08 |

Plan 11 Phase 6, decision X1 ([plan](../../../docs/plans/completed/2026-12-08-plan-11-after-0-9-0.md)); Q-162. It follows [Spec 10036](../10036-delete-retired-sources/spec.md), which deleted three boards the same way. Line references are **read** at `c43215dc7`.

## 1. Problem

Spec 10035 retired drupaljobs, functionalworks, crunchboard and androidjobs in 0.9.0 with removal target 0.10.0: each board has closed. Their code, `Site` values and registrations are dead weight.

## 2. Decisions

What goes: `packages/plugins/source-drupaljobs`, `source-functionalworks`, `source-crunchboard`, `source-androidjobs`; their `Site` values; their lines in `packages/plugins/index.ts`, `tsconfig.base.json` and `jest.config.js`; their imports and modules in `apps/cli/src/cli.module.ts`; their entries in `packages/plugins/merge-default/src/site-category-defaults.ts`; their `RETIREMENTS` entries; their lines in `scripts/__tests__/fixtures/plugin-rules-baseline.json`; their README rows and the "Retired sources" paragraph's present tense.

Tests that used drupaljobs as their retired example use monster (retired by Spec 10038, Q-163), found with a case-insensitive search so `Site.DRUPALJOBS` is found too.

Removing the `Site` values is breaking for a REST or GraphQL client that names them: a 400 from `@IsEnum` (REST) or an enum error (GraphQL) instead of a `not_registered` row. Assay names none.

What stays: history (specs, plans, `docs/log.md`, `docs/questions.md`, the changelogs, `docs/upstream-review/`).

## 3. Test plan

Shown failing at `c43215dc7` first: `ScraperInputDto` validation rejects `siteType` naming each of the four (`deleted-sources.spec.ts`). Then the moved retired-path tests, the registration and MCP tests, type check, `test:core`, `test:scripts`, and a case-insensitive search that finds only the mentions §2 keeps.

## 4. Records

`docs/API_CHANGELOG.md` `[Unreleased]` (breaking) and `docs/UPGRADE_GUIDE.md` 0.10.0; Q-162 marked done; a deviations row for the deleted upstream plugins; `docs/index.md`, `docs/log.md`.
