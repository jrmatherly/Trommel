# Tasks: 10018 — Dice: work mode, job type and full descriptions from the job page

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10018 |
| Status       | in progress |
| Last updated | 2026-12-07 |

- [x] Task 1 (plan 8 Task A1, Steps 1 and 3): The spec folder, index and log rows; the live findings (`fields=` replaces the defaults, the `workplaceTypes` literals, `guid` is the page id, the JSON-LD description is HTML); the line references re-checked
- [x] Task 2 (Task A1, Steps 2 and 3): The dated captures in `packages/plugins/source-dice/__tests__/fixtures/`: robots.txt, two search API pages, three job pages, `challenge.synthetic.html`
- [x] Task 3 (Task A2): `mapDiceSearchJob` with `DICE_SEARCH_FIELDS`, work mode, job types, `descriptionComplete: false`, `skills: []`; `DICE_CRAWL_POLICY`; no sleeps, no browser User-Agent; `dice.mapping.spec.ts`; leaves `pacing`
- [ ] Task 4 (Task A3): `dice.detail.ts`: budget, time budget, abort signal, cache, `parseDiceDetail`; `dice.detail.spec.ts` and the budget tests; `.env.example`; deviations row; `API_CHANGELOG.md` and `descriptionDepth` name Dice; spec done
