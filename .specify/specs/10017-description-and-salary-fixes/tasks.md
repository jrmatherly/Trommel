# Tasks: 10017 — Himalayas pay periods, jobstreet descriptions, Dribbble cards

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10017 |
| Status       | in progress |
| Last updated | 2026-12-07 |

- [x] Task 1 (plan 8 Phase F, Step 1): The spec folder, index and log rows; the live findings (Himalayas `salaryPeriod`, jobstreet's challenge, Dribbble's cards and job page); the line references re-checked
- [x] Task 2 (Step 1): The dated captures in each plugin's `__tests__/fixtures/`: Himalayas robots.txt and API page, jobstreet challenge page, Dribbble robots.txt, job list and one job page
- [x] Task 3 (Step 2): Himalayas: `salaryPeriod` through `getCompensationInterval`, nullable bounds, `descriptionComplete: true`, no browser User-Agent; `himalayas.service.spec.ts`; leaves `noServiceSpec`
- [ ] Task 4 (Step 3): jobstreet: `description` over `teaser`, `descriptionComplete: false`, no browser User-Agent; `jobstreet.service.spec.ts`; leaves `noServiceSpec`
- [ ] Task 5 (Step 4): Dribbble: today's cards parsed, the 500 cut gone on the deprecated `__NEXT_DATA__` path, no browser User-Agent; `dribbble.service.spec.ts`; leaves `noServiceSpec`; deviations rows; spec done
