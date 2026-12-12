# Spec 10038 — retire boards that cannot return jobs

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10038 |
| Status       | done |
| Area         | `packages/plugin` (`config/retired-sources.ts`), the seven plugins' `@deprecated` notes, `apps/mcp`, `tool_manifest.json`, `.env.example`, README, docs |
| Last updated | 2026-12-08 |

Plan 11 Phase 2, decisions B2, B3 and B4 ([plan](../../../docs/plans/completed/2026-12-08-plan-11-after-0-9-0.md); evidence in [findings](../../../docs/plans/completed/2026-12-08-plan-11-findings.md) §1, §2 and §6); Q-163. Line references are **read** at `ac713e2b3`. Ships in 0.10.0. It follows [Spec 10035](../10035-retire-closed-boards/spec.md).

## 1. Problem

Seven boards fail on every production search, and none can be fixed within the crawl policy (no evasion, robots.txt respected).

## 2. Evidence

Re-checked on 2026-12-08 at 20:11 UTC with the Trommel User-Agent, robots.txt first (authenticjobs and careeronestop allow `/`; iosdevjobs has none):

| Board | Check | Answer | Earlier evidence |
| --- | --- | --- | --- |
| iosdevjobs | `GET iosdevjobs.com/` | 200, "iOS Dev Jobs is no longer active" | Wayback: a holding page since 2026-03-10 (findings §1) |
| authenticjobs | `GET authenticjobs.com/api/` | 404, "That address is not a page on Authentic Jobs" | findings §6 |
| careeronestop | its technical-information page | 403 to our User-Agent, so not re-read | "Currently, we are not accepting new API registrations" (read earlier on 2026-12-08, findings §6); the plugin's URL layout and field names are wrong |
| jobsacuk | none (the plan names no new request) | | the plugin's feed returns 500, last RSS in 2022; tagged GB (findings §1) |
| web3career | none | | `token=public` redirects to the API page; a token needs a captcha form (findings §1) |
| monster | none | | DataDome captcha for our User-Agent; robots.txt disallows `/jobs/search?`; production 403s (findings §2) |
| careerbuilder | none | | as Monster (findings §2) |

## 3. Decisions

- The seven join `RETIREMENTS` with question `Q-163` and `removeIn: '0.11.0'`, each with a one-line reason. Their services are marked `@deprecated` with that target.
- They leave the MCP source list (`apps/mcp/src/index.ts`, `tools.ts`, the generated ids), `tool_manifest.json`'s `job_boards`, and the README's source tables and `siteType` list, and join its "Retired sources" section. `.env.example` marks the `CAREERONESTOP_*` and `AUTHENTICJOBS_API_KEY` lines retired.
- Under `EVER_JOBS_MARKETS=US` the `Markets:` line drops from 33 to 32 boards not registered (jobsacuk is GB, and discovery checks retirement first); `UPGRADE_GUIDE.md` 0.10.0 says so.

Non-goals: deleting the packages (Phase 13, 0.11.0); web3career's token (Phase L).

## 4. Test plan

Shown failing at `ac713e2b3` first: `retired-sources.spec.ts` expects the eleven retired boards; `plugin-discovery-retired-closed.spec.ts` expects `Skipping retired plugin: … (monster) — retired (Q-163), removal target 0.11.0`. Then `scripts/__tests__/mcp-sources.spec.ts` and the MCP list test, `test:core`, `test:scripts`, the type check and `lint:docs`.

## 5. Records

`docs/API_CHANGELOG.md` `[Unreleased]` and `docs/UPGRADE_GUIDE.md` 0.10.0; the deviations row for `RETIREMENTS` names Q-163; `docs/index.md`, `docs/log.md`.
