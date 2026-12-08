# Plan: 10019 — Wellfound: full descriptions from the job page

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10019 |
| Status       | done |
| Last updated | 2026-12-07 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase C of [plan 8](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md). Commits in this order:

1. The spec (`docs(spec-10019): Wellfound detail descriptions`).
2. The dated captures alone (`test(plugin/source-wellfound): dated captures for Spec 10019`): robots.txt as served; the three list pages' `__NEXT_DATA__`, trimmed to their first companies (feed: 6 listings; role and location: 4 companies, 12 listings; remote page 2: 3 companies, 4 listings) with only the cache entries those reach; three job pages trimmed to their title and JSON-LD. No challenge was served, so `interstitial.synthetic.html` stays. Fixtures only, so every check stays green; the 2026-09-25 files stay until the code commit moves their tests.
3. `feat(plugin/source-wellfound): descriptions from the job page, capped and cached`, with `wellfound.detail.spec.ts`, the detail tests in `wellfound.service.spec.ts`, the parser tests moved to the dated captures, and the three 2026-09-25 fixtures removed; `WELLFOUND_CRAWL_POLICY`, no sleep; `WELLFOUND_MAX_DETAIL_FETCHES` in `.env.example`; the deviations row; `API_CHANGELOG.md` and the `descriptionDepth` description name Wellfound; spec done.

Plan 8's step "write the tests, run, expect FAIL" is run locally but not committed apart: the tests import `wellfound.detail.ts` and the new constants, which do not exist before their code, so a tests-only commit would fail the type check (AGENTS.md §8 wants each commit green). It is folded into the code commit, as Spec 10018 did.

Packages touched: `@ever-jobs/source-wellfound` (`wellfound.service.ts`, `wellfound.constants.ts`, new `wellfound.detail.ts`; `wellfound.parser.ts` is unchanged, the plan's Files line names it only for `looksLikeWellfoundChallenge`, which the detail parser imports); `@ever-jobs/models` (the `descriptionDepth` description only). Shared helpers reused: `BoundedTtlCache`, `parseJobPostingLd`, `markdownConverter`, `htmlToPlainText`, `extractEmails`, `getScrapeContext`, `classifyScrapeError`, `RobotsTxtCache` (tests).

## Risks

- Phase C sends a full text that a later scrape may replace with null (F18). It must not reach a deployed Trommel before Assay's guard (plan 8, Order); 0.7.0 is the gate.
- The job page is server-rendered HTML, not an API. The JSON-LD block is the stable part; a page without it parses to `null`, reported as `blocked`, and the job keeps its list data.
- Up to 2,400 extra requests a day to `wellfound.com`, about 1,440 reachable at its pacing (spec §3.4).
- Wellfound sits behind Cloudflare. No request was challenged on 2026-12-07; if it starts challenging job pages, each scrape reports `blocked` and caches nothing.
