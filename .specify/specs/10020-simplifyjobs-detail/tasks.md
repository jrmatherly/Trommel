# Tasks: 10020 — SimplifyJobs: description and skills from the job page

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10020 |
| Status       | in progress |
| Last updated | 2026-12-07 |

- [x] Task 1 (plan 8 Phase D, Step 1): The spec folder, index and log rows; the live findings (the description in the JSON-LD and `__NEXT_DATA__`, the skills only in `__NEXT_DATA__`, the 308 to the slugged page, robots.txt allows `/p/` and refuses `/jobs/click/`, no challenge served, the pacing and the per-day arithmetic); the line references re-checked
- [ ] Task 2 (Step 1): The dated captures in `packages/plugins/source-simplifyjobs/__tests__/fixtures/`: robots.txt, two job pages, the two feed rows; `challenge.synthetic.html`
- [ ] Task 3 (Steps 2 and 3): `simplifyjobs.detail.ts`: budget, time budget and budget signal, abort signal, cache, `parseSimplifyDetail` with the skills rules; no job page after a refused feed; the redirect pin names `simplify.jobs`; `simplifyjobs.detail.spec.ts` and the detail tests in `simplifyjobs.service.spec.ts`; `.env.example`; deviations row; `API_CHANGELOG.md` and `descriptionDepth` name SimplifyJobs; spec done
