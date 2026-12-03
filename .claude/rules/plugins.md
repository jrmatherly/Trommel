---
paths:
  - "packages/plugins/**"
  - "packages/plugin/**"
  - "packages/models/src/enums/site.enum.ts"
---

# Plugin rules

The contract and the package layout are in `AGENTS.md` §5. These are the points that go wrong.

## Registration

- A source plugin is wired in four shared files: `packages/models/src/enums/site.enum.ts`, `packages/plugins/index.ts`, `tsconfig.base.json` (`paths`) and `jest.config.js` (`moduleNameMapper`). A feature plugin (dedup, merge, store, liveness, legitimacy, career level) needs only the last two.
- For a company plugin (`source-company-*`), `scripts/wire-company-source-tail.ts` adds the four lines at the tail of each block. Use it instead of editing by hand, so parallel branches rebase as keep-both. For any other source plugin, add the lines by hand at the tail.
- `scripts/__tests__/plugin-registration.spec.ts` fails when a plugin directory is missing a line. Run `npm run test:scripts` after adding a plugin. It does not look for stale lines left behind by a removed plugin; the type check catches a stale import in `index.ts`, and the alias and mapping lines must be removed by hand.
- When a company plugin's `Site` token is not what its domain derives to (strip `www.`, strip a trailing `.com`, dots to underscores), declare `companyDomains` in `@SourcePlugin`.

## Boundaries

- A plugin imports from `@ever-jobs/models`, `@ever-jobs/common` and `@ever-jobs/plugin`. It never imports another plugin package.
- The core (`apps/api`, `apps/cli`) discovers sources through `PluginRegistry`. Never hardcode a source list there.
- All HTTP goes through the `@ever-jobs/common` HTTP client. A plugin does not import `axios`, `got`, `node-fetch` or `undici`, and does not call Node's `fetch`. The one exception is `fetch` run inside a browser page through the shared browser pool, as `source-tesla` does.

## Crawl policy (Spec 1690)

- Do not add sleeps, delays or retry loops for politeness. The per-host limiter and the retries live in `HttpClient`. Declare a site's needs in `@SourcePlugin({ crawl })`.
- Never re-request a 429 sooner than the client would.
- Fetch detail pages of a fragile site sequentially (`for ... await`), not as a fan-out.
- Do not set a browser User-Agent. A plugin's own UA needs `userAgentMode: 'plugin'` and a `userAgentReason`.
- Fan-out uses `Promise.allSettled`, never `Promise.all`.
- Guide: `docs/CRAWL_POLICY.md`.

## Results and errors

- `scrape()` returns `new JobResponseDto(jobs, diagnostics)`, never a bare object literal.
- In a `catch`, return what was collected with `classifyScrapeError(err)`. Do not swallow the error and return an empty list: an empty board and a failed request must stay distinguishable.
- Bound the result set to the request's `resultsWanted`.
- Log with `Logger` from `@nestjs/common`. No `console.log`.

## Tests

- Each plugin has `__tests__/<plugin>.service.spec.ts` with at least one happy-path test and one failure test that asserts the diagnostic reason, not only `jobs: []`.
- Captured upstream payloads go in `__tests__/fixtures/`. That directory is the only place a `.js` file may live.
- Live tests are `*.e2e-spec.ts` and run on a separate CI shard.
