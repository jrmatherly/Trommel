# Plan: 10020 — SimplifyJobs: description and skills from the job page

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10020 |
| Status       | done |
| Last updated | 2026-12-07 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase D of [plan 8](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md). Commits in this order:

1. The spec (`docs(spec-10020): SimplifyJobs description and skills from the job page`).
2. The dated captures alone (`test(plugin/source-simplifyjobs): dated captures for Spec 10020`): `robots.2026-12-07.txt` as served; `job-09b85c76.2026-12-07.html` and `job-1fbefab0.2026-12-07.html`, each job page trimmed to its title, its JSON-LD and its `__NEXT_DATA__` (kept whole); `newgrad-rows.2026-12-07.json`, the two feed rows those pages belong to, as served; `challenge.synthetic.html`, since no challenge was served. Fixtures only, so every check stays green.
3. `feat(plugin/source-simplifyjobs): description and skills from the job page`, with `simplifyjobs.detail.spec.ts` and the detail tests in `simplifyjobs.service.spec.ts`; `SIMPLIFYJOBS_MAX_DETAIL_FETCHES` in `.env.example`; the deviations row; `API_CHANGELOG.md` and the `descriptionDepth` description name SimplifyJobs, with Spec 10015's deviations row; spec done.

Plan 8's step "write the tests, run, expect FAIL" is run locally but not committed apart: the tests import `simplifyjobs.detail.ts` and the new constants, which do not exist before their code, so a tests-only commit would fail the type check (AGENTS.md §8 wants each commit green). It is folded into the code commit, as Specs 10018 and 10019 did. The new service tests are also run against the old service (with the new module present), to show they fail there.

Packages touched: `@ever-jobs/source-simplifyjobs` (`simplifyjobs.service.ts`, `simplifyjobs.constants.ts`, `simplifyjobs.mapper.ts` (its comment only), new `simplifyjobs.detail.ts`); `@ever-jobs/models` (the `descriptionDepth` description only). Shared helpers reused: `BoundedTtlCache`, `parseJobPostingLd`, `markdownConverter`, `htmlToPlainText`, `extractEmails`, `getScrapeContext`, `classifyScrapeError`, `RobotsTxtCache` (tests).

## Risks

- Phase D sends a full text and skills that a later scrape may replace with null (F18). Assay's guard is deployed (`v0.3.12`), and plan 8's Order still ships this with 0.7.0.
- The skills come from `__NEXT_DATA__`, Simplify's private page state, which can change on any deploy. A page whose state moves keeps its JSON-LD description and loses only its skills (`[]`), with no diagnostic; a page that loses its JSON-LD reports `unknown` and is not cached.
- Up to 2,400 job pages a day to `simplify.jobs` (4,800 round trips with the 308s, spec §3.5). The site is behind Cloudflare; no request was challenged on 2026-12-07; if it starts challenging, each scrape reports `blocked` at the first challenge page, stops its job pages and caches nothing.
- A second host for a plugin that so far read only a static CDN, and a dependency on a page Simplify serves for people, not a published feed.
