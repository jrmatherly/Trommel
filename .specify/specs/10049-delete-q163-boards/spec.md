# Spec 10049 — delete the boards Q-163 retired

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10049 |
| Status       | done |
| Area         | the seven plugin packages, the registration files, `apps/cli`, `apps/mcp` tests, `packages/plugins/merge-default`, `packages/plugin` (`RETIREMENTS`, `SOURCE_MARKETS`), tests, `.env.example`, README |
| Last updated | 2026-12-08 |

Plan 11 Phase 13 ([plan](../../../docs/plans/completed/2026-12-08-plan-11-after-0-9-0.md)), decisions B2, B3 and B4; Q-163. It follows [Spec 10042](../10042-delete-q162-boards/spec.md), which deleted the four Q-162 boards the same way. Line references are **read** at `fd62882e1`.

## 1. Problem

[Spec 10038](../10038-retire-failing-boards/spec.md) retired seven boards in 0.10.0 with removal target 0.11.0, because none can return jobs within the crawl policy. None came back before 0.11.0: no web3career token was obtained (the plan's one way back). Their code, `Site` values and registrations are dead weight.

Deleting them leaves `RETIREMENTS` empty, but the retirement path (discovery skips the board, a named one gets a `not_registered` row with `retired (<question>)`, the row stays out of the completeness record) must stay tested for the next retirement.

## 2. The seven boards and where each goes from

| Board | `Site` | Package | Other places |
| --- | --- | --- | --- |
| iosdevjobs | `IOSDEVJOBS` | `source-iosdevjobs` | `SOURCE_MARKETS` (global) |
| jobsacuk | `JOBSACUK` | `source-jobsacuk` | `SOURCE_MARKETS` (GB) |
| web3career | `WEB3CAREER` | `source-web3career` | `SOURCE_MARKETS` (global) |
| monster | `MONSTER` | `source-monster` | `SOURCE_MARKETS` (US); `apps/mcp/README.md` example list |
| careerbuilder | `CAREERBUILDER` | `source-careerbuilder` | `SOURCE_MARKETS` (US) |
| authenticjobs | `AUTHENTICJOBS` | `source-authenticjobs` | `.env.example` `AUTHENTICJOBS_API_KEY` |
| careeronestop | `CAREERONESTOP` | `source-careeronestop` | `SOURCE_MARKETS` (US); `.env.example` `CAREERONESTOP_API_KEY`, `CAREERONESTOP_USER_ID` and the line 27 note; the list-mode audit's exemption and keyword-only checks |

For every board: the package (`git rm`); its `Site` value (`packages/models/src/enums/site.enum.ts`); its lines in `packages/plugins/index.ts`, `tsconfig.base.json` and `jest.config.js`; its import and module in `apps/cli/src/cli.module.ts`; its entry in `packages/plugins/merge-default/src/site-category-defaults.ts`; its `RETIREMENTS` entry; its line in `scripts/__tests__/fixtures/plugin-rules-baseline.json`; its `jest.mock` in `apps/api/src/jobs/__tests__/jobs.service.spec.ts`; the README's "Retired sources" paragraph, which moves to the past tense as Spec 10042's did.

Already done by Spec 10038, so nothing to remove: `tool_manifest.json`, the MCP server's source list (`apps/mcp/src/index.ts`; except the `search_jobs` description's "iOS Dev Jobs", a display name the id-based guard in `mcp-sources.spec.ts` cannot see, removed here after review), the catalogue (`apps/mcp/src/tools.ts`) and the README tables. `npm run generate:mcp-sources` is rerun to prove the generated list is unchanged; `apps/mcp/__tests__/tools-list-sources.spec.ts` keeps its count and only its comment changes.

## 3. Decisions

### 3.1 The retired path is tested with a fixture map

`RETIREMENTS` stays exported and typed, now `{}`, with a comment that it is empty until the next retirement. Production code still reads it.

The functions that answer "is this site retired" (`isRetiredSource`, `retiredDetail`, `notRegisteredDetail`, `isNamedUnregisteredRow`, and discovery's skip line) read one module-level binding, `activeRetirements`, which is `RETIREMENTS` unless a test replaces it with:

```ts
/** Test seam (Spec 10049): use `retirements` instead of RETIREMENTS; no argument restores it. */
export function setRetirementsForTesting(retirements?: Retirements): void
```

It is exported from `@ever-jobs/plugin` so the `apps/api` tests reach the same module instance the service uses. Each test that uses it calls it in `beforeEach` and restores in `afterEach`. Discovery reads `removeIn` through a new `retirementOf(site)` instead of indexing `RETIREMENTS`.

`isNamedUnregisteredRow` matched a set of details built at import time from `RETIRED_SOURCES`; it now checks the retired details of `activeRetirements` at call time, so a fixture retirement's row is recognised. The site lookups use an own-property check, so `constructor` or `toString` is never "retired" (`site in RETIREMENTS` said yes for both).

`RETIRED_SOURCES` stays, derived from `RETIREMENTS` (now `[]`); the scripts tests that read it keep working.

The fixture: `{ [Site.HIMALAYAS]: { question: 'Q-999', removeIn: '99.0.0' } }`, an ordinary registered board, so the tests show that a retirement overrides registration.

Rejected: `jest.mock` of the config module (the functions read `RETIREMENTS` inside the module, so a mocked export does not reach them); an optional map parameter on each function (it would thread through `JobsService` and discovery for tests only).

### 3.2 Tests

- `retired-sources.spec.ts`: pins `RETIREMENTS` to `{}` and `RETIRED_SOURCES` to `[]`; the retired-path cases use the fixture; a case checks that the seam restores the real map.
- `plugin-discovery-retired-closed.spec.ts`, `plugin-discovery-disabled.spec.ts`: the fake plugin is the fixture site; the skip line reads `retired (Q-999), removal target 99.0.0`.
- `source-markets.spec.ts`: the retired-before-markets case uses the fixture.
- `jobs.service.not-registered.spec.ts`: the retired cases use the fixture.
- Tests that only use a `retired (Q-163)` string as a named-row detail (`search-completeness.spec.ts`, `jobs.controller.spec.ts`, `jobs.service.log-levels.spec.ts`) use the fixture through the seam, so the detail is still one the code recognises.
- `jobs.service.multi-location.spec.ts` used monster as any live site; it uses another.
- `list-mode-source-audit.spec.ts`: CareerOneStop leaves the keyword-only lists; stepstone and Jooble keep them working.
- `deleted-sources.spec.ts` adds the seven: naming one is a 400. Shown failing at `fd62882e1` first.

### 3.3 What stays

- History: specs, plans, `docs/log.md`, `docs/questions.md`, the changelogs, `docs/upstream-review/`.
- The CareerOneStop path redaction in `packages/common/src/http/raw-capture.ts` and its tests: it scrubs a credential an operator may still have set, from any capture, and removing it would touch `@ever-jobs/common` and every plugin suite for no gain.
- Mentions of the websites rather than our plugins: Exa's excluded domain `monster.com`, Ceipal's `apply_job_monster` field, words in recorded HTML fixtures.

### 3.4 Compatibility

Removing the `Site` values is breaking for a REST or GraphQL client that names one: a 400 from `@IsEnum` (REST) or an enum error (GraphQL) instead of a `not_registered` row. Assay names none. Under `EVER_JOBS_MARKETS=US` the `Markets:` line stays at 32 boards not registered: discovery checked retirement before markets, so jobsacuk was not counted in 0.10.0 either.

## 4. Test plan

Shown failing at `fd62882e1` first: `ScraperInputDto` validation rejects `siteType` naming each of the seven (`deleted-sources.spec.ts`). Then the converted retired-path tests, `packages/plugin`'s suites, the MCP tests, type check, `test:core`, `test:scripts`, `lint:docs`, and a case-insensitive search that finds only the mentions §3.3 keeps.

## 5. Records

`docs/API_CHANGELOG.md` `[Unreleased]` (breaking) and `docs/UPGRADE_GUIDE.md` 0.11.0; Q-163 marked done; a deviations row for the deleted upstream plugins; `docs/index.md`, `docs/log.md`; the plan's Phase 13 steps.
