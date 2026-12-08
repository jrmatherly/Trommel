# Tasks: 10027 — fourdayweek reads the robots-allowed v2 API

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10027 |
| Status       | draft |
| Last updated | 2026-12-08 |

- [x] Task 1 (plan 9 Phase 6, Step 1): The spec folder; the salary unit settled with one job-page capture (cents); index and log rows; line references read at `1b065ee75`
- [ ] Task 2 (Step 1): Dated fixtures under `packages/plugins/source-4dayweek/__tests__/fixtures/`: robots.txt, two v2 pages trimmed to two jobs each, the Bloomreach job page's JSON-LD without its description
- [ ] Task 3 (Step 2): `fourdayweek.service.spec.ts` per spec §5, shown failing on the old service
- [ ] Task 4 (Step 3): Implement (constants without the Chrome User-Agent, v2 types, service, `crawl`); e2e spec updated; `source-4dayweek` out of `noServiceSpec`; records (deviations row, F22 note, `docs/CRAWL_POLICY.md` refused list, `API_CHANGELOG.md`, `UPGRADE_GUIDE.md` 0.8.0, Q-156, plan 9 Phase 6 and its index row); spec done
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, the plugin's suite.
