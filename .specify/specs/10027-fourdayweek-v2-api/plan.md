# Plan: 10027 — fourdayweek reads the robots-allowed v2 API

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10027 |
| Status       | done |
| Last updated | 2026-12-08 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase 6 of [plan 9](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md). Commits in this order:

1. The spec (`docs(spec-10027): fourdayweek reads the robots-allowed v2 API`), with its `docs/index.md` row and `docs/log.md` entry; Q-156 points at it.
2. The fixtures (`test(plugin/source-4dayweek): dated v2 captures`): robots.txt, two trimmed v2 pages and the Bloomreach job page's JSON-LD, all dated 2026-12-08.
3. `fix(plugin/source-4dayweek): read the robots-allowed v2 API`: the service spec, shown failing first on the old code; constants, types and service rewritten; the Chrome User-Agent deleted; `@SourcePlugin({ crawl })`; the e2e spec updated; `source-4dayweek` out of `noServiceSpec`; records (deviations row, F22 note, `docs/CRAWL_POLICY.md` refused list, `API_CHANGELOG.md`, `UPGRADE_GUIDE.md` 0.8.0, Q-156, plan 9 Phase 6, index rows); spec done.

The tests are written first, run against the old service and shown failing, then committed with the code in one commit (AGENTS.md §8 wants each commit green).

Packages touched: `packages/plugins/source-4dayweek/` and the plugin-rules baseline. No shared package changes, so the four registration places stay as they are.

## Risks

- **Ids change** (`4dayweek-<UUID>`); spec §3.4. Assay has no recent fourdayweek rows (refused since `respect`); old rows age out.
- **The site may change its v2 shape.** The mapper reads every field defensively; a missing `data` array is reported `unknown`, not an empty board.
- **Rate limit.** 60 a minute; one request a second plus `resultsWanted` bounding (a 100-job search is one request) keeps a search far below it. Several concurrent searches share one host bucket, which the crawl policy serialises.
- **Employer salary text.** The amounts are what the employer wrote (spec §2); Trommel does not second-guess them.
