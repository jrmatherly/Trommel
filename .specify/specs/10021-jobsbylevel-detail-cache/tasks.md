# Tasks: 10021 — JobsByLevel: keep details a week and respect the daily limit

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10021 |
| Status       | in progress |
| Last updated | 2026-12-07 |

- [x] Task 1 (plan 8 Phase E, Step 1): The spec folder, index and log rows; the refusal text from production's log; the one live not-found answer; what changes in Spec 1693; the line references re-checked
- [x] Task 2 (Step 1): The captures in `packages/plugins/source-jobsbylevel/__tests__/fixtures/`: `jobsbylevel-get-job-not-found.2026-12-07.json`, `jobsbylevel-get-job-daily-limit.synthetic.json`
- [ ] Task 3 (Steps 2 and 3): Cache first in every depth; budget 25 / 40 on network reads, newest first; the 45 s time budget, the budget signal and the scrape's abort; the refusal and truncation rules; the daily mark; the not-found answer; skills rules; the 7-day detail TTL and 2,500 entries; tests; `.env.example`; deviations row; `API_CHANGELOG.md` and `descriptionDepth` give JobsByLevel's numbers; spec done
