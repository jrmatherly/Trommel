# Spec 10033 — market tags for the regional boards; company boards stay global

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10033 |
| Status       | done |
| Area         | `packages/plugin/src/config/source-markets.ts`, `scripts/propose-source-markets.ts` (new), `scripts/wire-company-source-tail.ts`, docs |
| Last updated | 2026-12-08 |

Plan 10 Phase 3, decisions M4 and M7 ([plan](../../../docs/plans/completed/2026-12-08-plan-10-markets-and-locations.md)), as ruled during execution (ledger, Task 3). Line references are **read** at `125520cf9`. Ships in 0.9.0.

## 1. Problem

Spec 10032 tagged the 64 boards the 2026-12-08 research covered. 1,902 plugins are untagged and count as global, among them 24 regional boards that each serve one country or region, and about 1,660 company boards. M7 planned to tag company boards from the countries of their recorded jobs.

## 2. Decisions

### 2.1 Company boards are not tagged from fixtures

Measured over the 1,902 untagged plugins' JSON fixtures (a prototype, 2026-12-08): no fixtures 229; fewer than three jobs with a country 1,083; only US 229; US and other countries 108; one non-US country 131; several non-US countries 122. The samples are three to six jobs and misplace multinationals: abbvie's are in Mexico, Ireland and Costa Rica, abinbev's in Nigeria, Eswatini and Lesotho, accor's in Chile and Germany. A non-US tag from them would make a US deployment silently drop those boards' US jobs. So company boards stay untagged (global); a US client's per-job country filter still drops their non-US jobs. M7's script becomes a report:

`scripts/propose-source-markets.ts` reads each untagged plugin's JSON fixtures, collects the countries of their location values through `parseLocationList`, and prints a proposal per plugin with its evidence (`few`, `US only`, `US and others`, `one non-US country`, `several non-US countries`, plus the countries and job count). It changes no file. Its rule is a pure, tested function. The owner decides from its output whether any board gets a tag.

### 2.2 The regional boards are tagged by hand

Each from its plugin code (host, and the country it searches):

| Board | Tag | Evidence |
| --- | --- | --- |
| bayt | AE, SA, QA, KW, BH, OM, EG, MA, JO, LB, DZ, TN, IQ, PS, LY, SD, SY, YE | `BAYT_COUNTRY_PATHS`; any other request country searches `/en/international/`, whose countries are `BAYT_EXTRA_COUNTRIES` (corrected by Spec 10037) |
| bdjobs | BD | bdjobs.com |
| berlinstartupjobs | DE | berlinstartupjobs.com |
| djinni | UA | djinni.co |
| duunitori | FI | duunitori.fi |
| eurojobs | the EU members, GB, CH, NO, IS | eurojobs.com, Europe-wide |
| germantechjobs | DE | germantechjobs.de |
| getonboard | CL, CO, MX, PE, AR, BR, UY, EC | getonbrd.com, Latin America |
| guardianjobs | GB | jobs.theguardian.com |
| habrcareer | RU | career.habr.com |
| hasjob | IN | hasjob.co |
| headhunter | RU, BY, KZ, UZ | api.hh.ru |
| infojobs | ES | api.infojobs.net (Spain) |
| internshala | IN | internshala.com |
| jobindex | DK | jobindex.dk |
| jobsch | CH | jobs.ch |
| jobsdb | SG, HK, TH | `siteKey: 'SG-Main'`, "covers SG, HK, TH" |
| jobsinjapan | JP | jobsinjapan.com |
| jobstreet | MY | `siteKey: 'MY-Main'` |
| mycareersfuture | SG | mycareersfuture.gov.sg |
| nofluffjobs | PL | nofluffjobs.com |
| solidjobs | PL | solid.jobs |
| stepstone | DE | always `www.stepstone.de` ("TODO: multi-country", `stepstone.service.ts:46`) |
| swissdevjobs | CH | swissdevjobs.ch |

naukri is retired and is deleted in Phase 6; it gets no tag.

### 2.3 New company plugins are tagged global by the wiring script

`wireTail` (`scripts/wire-company-source-tail.ts`) gains a fifth file, `packages/plugin/src/config/source-markets.ts`: it appends `[Site.<KEY>]: GLOBAL,` just above the closing `});` of `SOURCE_MARKETS`, idempotent and a pure tail addition like the other four. So a scaffolded company plugin passes the Spec 10032 registration check without a hand edit.

## 3. Non-goals

Tagging company boards; a request `markets` field; the closed boards (Phase 5).

## 4. Contracts

No API change. `SOURCE_MARKETS` gains 24 entries; the `noMarketTag` baseline shrinks by 24.

## 5. Test plan

Shown failing on `125520cf9` first.

- `packages/plugin/__tests__/source-markets.spec.ts`: each regional board is outside under `US` and inside under one of its countries.
- `scripts/__tests__/propose-source-markets.spec.ts`: the rule for each class, including the three-job threshold.
- `scripts/__tests__/wire-company-source-tail.spec.ts`: a new company plugin gets `[Site.KEY]: GLOBAL,` at the tail of `SOURCE_MARKETS`; idempotent; every original line survives.
- `plugin-registration.spec.ts` with the baseline shrunk (`UPDATE_PLUGIN_RULES_BASELINE=1`).

## 6. Records

`docs/UPGRADE_GUIDE.md` (0.9.0: regional boards tagged; company boards global); `.claude/rules/plugins.md` and the new-plugin skill (the wiring script writes the tag); plan 10 M7 marked as ruled; `docs/index.md`, `docs/log.md`.
