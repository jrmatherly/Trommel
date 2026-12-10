---
paths:
  - "packages/plugins/**"
  - "packages/plugin/**"
  - "packages/models/src/enums/site.enum.ts"
---

# Plugin rules

`AGENTS.md` §5 points here. The contract and the package layout come first, then the points that go wrong.

## Contract

```ts
// packages/models/src/interfaces/scraper.interface.ts
export interface IScraper {
  scrape(input: ScraperInputDto): Promise<JobResponseDto>;
}

// packages/plugin/src/interfaces/plugin-metadata.interface.ts
export interface IPluginMetadata {
  site: Site;             // unique enum value
  name: string;           // human-readable
  category: PluginCategory;
  isAts?: boolean;
  companyDomains?: string[]; // company domains this plugin serves
  credentials?: ReadonlyArray<PluginCredential>; // env names a keyed source needs; undeclared = never skipped (Spec 10040)
  requiresInput?: ReadonlyArray<PluginRequiredInput>; // 'companyUrl' | 'companySlug'; a search that does not name the source skips it without one (Spec 10050)
  // more optional fields: see the file
  description?: string;
}
```

**Company plugins:** callers may address a plugin by the company's domain
(`companyDomain`), which is otherwise resolved by deriving a token from the
domain (Spec 5069: strip `www.`, strip a trailing `.com`, dots → underscores).
If a new company plugin's `Site` token is **not** what that rule derives from the
company's domain — e.g. the plugin is named after an ATS board slug — declare the
domain so the plugin stays reachable (Spec 5086):

```ts
@SourcePlugin({
  site: Site.STOKE_SPACE,      // token: 'stokespacetechnologies'
  name: 'Stoke Space',
  category: 'company',
  companyDomains: ['stokespace.com'],
})
```

List every host the company answers on (acquisitions, rebrands, legacy domains).
Two plugins must never declare the same host; the first claim wins and the second
is logged and ignored.

A plugin package MUST contain:

```
packages/plugins/<plugin-id>/
├── package.json            # name "@ever-jobs/<plugin-id>", "main": "src/index.ts"
├── tsconfig.json           # extends ../../../tsconfig.base.json
├── src/
│   ├── index.ts            # barrel: re-export module + service
│   ├── <plugin>.module.ts  # NestJS @Module
│   └── <plugin>.service.ts # @Injectable + @SourcePlugin({ ... })
└── __tests__/              # unit tests for THIS plugin (jest)
```

Then register in **five** places for **source** plugins (failure to do so makes the
plugin invisible, or untagged):

1. `packages/models/src/enums/site.enum.ts` — add the `Site.<KEY>` value.
2. `packages/plugins/index.ts` — append to `ALL_SOURCE_MODULES`.
3. `tsconfig.base.json` `paths` — `@ever-jobs/<plugin-id>: ["packages/plugins/<plugin-id>/src/index.ts"]`.
4. `jest.config.js` `moduleNameMapper` — mirror the path alias.
5. `packages/plugin/src/config/source-markets.ts` — a `SOURCE_MARKETS` tag (Spec 10032; the company wiring script writes `GLOBAL`, Spec 10033): `countries('US')`, `countries('DE')`…, `GLOBAL`, or a `request-country` resolver for a board that takes the request's country. Untagged counts as global at runtime, but `plugin-registration.spec.ts` refuses a new untagged plugin.

For **feature plugins** (e.g. `dedup-hybrid`, `merge-default`, `store-postgres-prisma`,
`career-level-classifier`) only **items 3 and 4** apply (the `tsconfig.base.json` alias and the `jest.config.js` mapping) — feature plugins bind under a
dedicated DI token (e.g. `DEDUP_ENGINE_TOKEN`) rather than the `Site` enum,
and they are imported by the consumer module directly, not via
`ALL_SOURCE_MODULES`.

## Registration

- A source plugin is wired in four shared files: `packages/models/src/enums/site.enum.ts`, `packages/plugins/index.ts`, `tsconfig.base.json` (`paths`) and `jest.config.js` (`moduleNameMapper`), and tagged in a fifth, `packages/plugin/src/config/source-markets.ts` (Spec 10032). For a company plugin the tail wiring script writes `GLOBAL` (Spec 10033); for any other plugin add the tag by hand. `scripts/propose-source-markets.ts` reports, from fixtures, which untagged boards might deserve a country tag; it changes nothing. A feature plugin (dedup, merge, store, liveness, legitimacy, career level) needs only the alias and the jest mapping.
- For a company plugin (`source-company-*`), `scripts/wire-company-source-tail.ts` adds the four lines at the tail of each block and a `GLOBAL` market tag at the tail of `SOURCE_MARKETS`. Use it instead of editing by hand, so parallel branches rebase as keep-both. For any other source plugin, add the lines by hand at the tail.
- `scripts/__tests__/plugin-registration.spec.ts` fails when a plugin directory is missing a line. It also fails on an incomplete package layout, on two plugins claiming one `companyDomains` host, and on a new plugin with no `SOURCE_MARKETS` tag (the `noMarketTag` baseline lists the plugins untagged when Spec 10032 landed; `UPDATE_PLUGIN_RULES_BASELINE=1` drops tagged ones from it). Run `npm run test:scripts` after adding a plugin. After deleting a plugin it fails on a leftover `SOURCE_MARKETS` tag or baseline line, and on a plugin that still delegates to it or to a retired source (`packages/plugin/src/config/retired-sources.ts`); the type check catches a stale import in `index.ts`; the alias and mapping lines must be removed by hand.
- When a company plugin's `Site` token is not what its domain derives to (strip `www.`, strip a trailing `.com`, dots to underscores), declare `companyDomains` in `@SourcePlugin`.

## Boundaries

- A plugin imports from `@ever-jobs/models`, `@ever-jobs/common` and `@ever-jobs/plugin`. It never imports another plugin package.
- The core (`apps/api`, `apps/cli`) discovers sources through `PluginRegistry`. Never hardcode a source list there.
- All HTTP goes through the `@ever-jobs/common` HTTP client. A plugin does not import `axios`, `got`, `node-fetch` or `undici`, and does not call Node's `fetch`. The one exception is `fetch` run inside a browser page through the shared browser pool, as `source-tesla` does.

## Crawl policy (Spec 1690)

- Do not add sleeps, delays or retry loops for politeness. The per-host limiter and the retries live in `HttpClient`. Declare a site's needs in `@SourcePlugin({ crawl })`.
- A new `sleep` or `randomSleep` call, any `setTimeout(` pause or a `waitForTimeout` in plugin source fails `npm run test:scripts`. The plugins that already have one are listed in `scripts/__tests__/fixtures/plugin-rules-baseline.json`, which only shrinks. A hand-written retry loop is not detected.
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
- A new plugin without `__tests__/*.service.spec.ts`, or whose spec never asserts on `diagnostics`, fails the same suite. When you fix a baselined plugin, run `UPDATE_PLUGIN_RULES_BASELINE=1 npx jest --testPathPatterns scripts/__tests__/plugin-registration` to remove its line.
- Captured upstream payloads go in `__tests__/fixtures/`. That directory is the only place a `.js` file may live.
- Live tests are `*.e2e-spec.ts`. Jest skips them unless `EVER_JOBS_E2E=1`, and the CI shard runs only with the `EVER_JOBS_LIVE_E2E` variable.
