# Notes: 10065 — MCP search tools: a required query, per-source reasons, `isRemote`

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10065 |
| Last updated | 2026-12-11 |

## Red (T1), at `1ceb98cea`

`npx jest apps/mcp/__tests__/tools-search-filters.spec.ts -t "Spec 10065"`: 16 failed, 2 passed. The two that passed assert what already held (no remote key without `remoteOnly`, no `sources` without a summary).

| Case | Failure |
| --- | --- |
| `requireQuery` (6 cases) | `requireQuery` is not a function |
| Blank query for the three tools | the promise resolved and a request was posted |
| Trimmed query | `searchTerm` was `' nurse '` |
| Remote key, three styles | no `isRemote` or `is_remote` in the body |
| Diagnostics URL | posted to `/api/jobs/search` |
| `sources` and the caps | `sources` undefined |

## Green (T2)

`npx jest apps/mcp/__tests__`: 207 passed (204 at first; one cache-hit case after the first review, two company/source cases after the second). Four specs asserted the old path and now assert `/api/jobs/search?diagnostics=true`.

## Second review

A second reviewer (a different model) found that the first version refused a blank query even when `source` or `company` was named, a one-board listing that F14 never covered ("what is Stripe hiring for"). Both cases were red (`searchTerm` never posted), and are green after the fix. `search_remote_jobs` still refuses a blank query: it names every remote board itself.
