# Spec 10048 — One detail loop for Dice, Wellfound and Simplify

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10048 |
| Status       | done |
| Area         | `@ever-jobs/common` (`http/crawl/detail-phase.ts`), `source-dice` (`dice.detail.ts`), `source-wellfound` (`wellfound.detail.ts`), `source-simplifyjobs` (`simplifyjobs.detail.ts`) |
| Last updated | 2026-12-08 |

Plan 11 Phase 12, decision D1 ([plan](../../../docs/plans/completed/2026-12-08-plan-11-after-0-9-0.md); design in [findings](../../../docs/plans/completed/2026-12-08-plan-11-findings.md) §5 item 3). Line references are **read** at `c8e149ff7`.

## 1. Problem

Dice, Wellfound and Simplify each fetch job pages after the list scrape to fill in full descriptions, and each runs its own copy of the same loop: `enrichDiceJobs` (`dice.detail.ts:165-238`), `enrichWellfoundJobs` (`wellfound.detail.ts:129-201`) and `enrichSimplifyJobs` (`simplifyjobs.detail.ts:164-236`). Every policy change to that loop (the stop at the first refusal, the `budgetSignal` cancel, the Spec 10024 deadline) has been three identical edits and three test updates (`763e2f0ed`, `0319a8514`, `0263b5cca`, `e22d52976`). `statusOf` is copied verbatim in all three (`dice.detail.ts:151-156`, `wellfound.detail.ts:115-120`, `simplifyjobs.detail.ts:150-155`), `newestFirst` in two (`dice.detail.ts:139-148`, `wellfound.detail.ts:103-112`).

## 2. Scope

- Add `runDetailPhase<T, D>()` in `packages/common/src/http/crawl/detail-phase.ts`, beside `detailTimeBudgetMs` (`scrape-context.ts:73`), exported through `http/crawl/index.ts`. `newestFirst` and `statusOf` move there with it.
- Rewrite the three `enrich*Jobs` functions as calls to it. Their names, signatures and return values stay.

## 3. Non-goals

- **Any behaviour change.** The jobs touched, the order of fetches, the requests sent, the diagnostics returned, the warnings and their order, and the `X details:` log lines stay as they are. The three plugins' existing suites are the check and are not edited.
- **JobsByLevel** (`jobsbylevel.service.ts`). Its loop differs (a `DetailWindow`, `readDetail` returning `detail|'skip'|'stop'`, a daily fair-use mark, an MCP transport) and stays as it is (findings §5 item 3).
- Moving each plugin's parser, challenge test, cache, budget setting, `formatDescription` or `applyDetail` into common.

## 4. Contract

```ts
export interface DetailPhaseTarget {
  job: { datePosted?: unknown };
  key: string;
}

export interface DetailPhaseRuntime {
  now: () => number;
  budgetSignal: (ms: number) => AbortSignal;
}

export interface DetailPhaseOptions<T extends DetailPhaseTarget, D> {
  label: string;
  logger: { log(message: string): void };
  client: Pick<HttpClient, 'get'>;
  targets: T[];
  urlOf: (target: T) => string | undefined;
  cache: { get(key: string): D | undefined; set(key: string, detail: D): void };
  parse: (html: string) => D | null;
  looksLikeChallenge: (html: string) => boolean;
  apply: (job: T['job'], detail: D) => void;
  budget: () => number;
  fetchAllowed?: boolean;
  maxTimeMs: number;
  order?: 'newest-first' | 'as-given';
  signal: AbortSignal | undefined;
  runtime: DetailPhaseRuntime;
}

export function runDetailPhase<T extends DetailPhaseTarget, D>(
  options: DetailPhaseOptions<T, D>,
): Promise<ScrapeDiagnostics | undefined>;
```

| Parameter | Meaning |
| --------- | ------- |
| `label` | The log line's first word: `${label} details: ${hits} cached, ${fetched} fetched, ${failed} failed (window ${timeBudget} ms)`. |
| `logger` | The plugin's own `Logger`, so the line keeps its context name (`DiceDetail`, `WellfoundDetail`, `SimplifyJobsDetail`). |
| `client` | The HTTP client; each page is `client.get<string>(url, { responseType: 'text', signal: budgetSignal })`. |
| `targets` | The jobs to enrich, each with its cache key. |
| `urlOf` | The job page to fetch. `undefined` leaves the target out of both the cache pass and the fetches (Dice: a job without `jobUrl`). |
| `cache` | Read in the cache pass, written after a page parses. Each plugin passes its `BoundedTtlCache`. |
| `parse` | The plugin's page parser; `null` means the page has no detail. |
| `looksLikeChallenge` | Read only for a page `parse` refused: `true` ends the phase with `blocked`. |
| `apply` | Writes a detail (cached or fetched) onto the job. |
| `budget` | The number of pages one scrape may fetch. Called once, after the cache pass, and only when `fetchAllowed`, so its setting warning keeps its place and does not fire when fetching is off. |
| `fetchAllowed` | Default `true`. `false` serves the cache only (budget 0): Wellfound and Simplify after a refused list. |
| `maxTimeMs` | The plugin's time budget, cut by `detailTimeBudgetMs(maxTimeMs, undefined, runtime.now())`. |
| `order` | `newest-first` (default; by `job.datePosted`, ties and undated jobs in board order) or `as-given` (Simplify: its feed is already newest first). |
| `signal` | The scrape's abort signal, `getScrapeContext()?.signal`, read by the plugin through its own `@ever-jobs/common` import. Required, so a new caller cannot forget it. The plugins' service suites replace `getScrapeContext` with a `jest.mock` of `@ever-jobs/common`, and a call inside common would not see the mock. |
| `runtime` | The plugin's `*DetailRuntime` object, read at call time so a test that replaces `now` or `budgetSignal` still controls the phase. |

The loop, unchanged from the three copies:

1. Cache pass: each target with a URL, in board order; a hit is applied and counted, a miss is queued.
2. `budget` (0 when `fetchAllowed` is `false`), the time budget, `deadline = now() + timeBudget`, and `budgetSignal = runtime.budgetSignal(timeBudget)`.
3. For each queued target in `order`: stop when `fetched >= budget`, `now() >= deadline`, or either signal is aborted; otherwise count it fetched and get the page.
   - Parsed: cache it, apply it.
   - Not parsed and a challenge: failed, `blocked` "`<url>` answered a challenge page", stop.
   - Not parsed otherwise: failed, `unknown` "`<url>` has no JobPosting description", continue.
   - Thrown, after a signal aborted: stop, not counted as failed.
   - Thrown, a refusal (`refusalFromScrapeError`): failed, the refusal, stop.
   - Thrown with status 404 or 410: continue, not counted as failed.
   - Thrown otherwise: failed, `classifyScrapeError`, continue.
4. Log the line, then return `undefined` when nothing failed, otherwise the first failure's reason with "`<failed> of <fetched> detail fetches failed: <detail>`".

## 5. What stays in each plugin

| | Dice | Wellfound | Simplify |
| - | - | - | - |
| Parser, challenge test | `parseDiceDetail`, `looksLikeDiceChallenge` | `parseWellfoundDetail`, `looksLikeWellfoundChallenge` (`wellfound.parser.ts`) | `parseSimplifyDetail`, `looksLikeSimplifyChallenge` |
| Cache, reset | `detailCache`, `resetDiceDetailCache` | `detailCache`, `resetWellfoundDetailCache` | `detailCache`, `resetSimplifyDetailCache` |
| Budget setting | `diceDetailBudget` (`DICE_MAX_DETAIL_FETCHES`) | `wellfoundDetailBudget` | `simplifyDetailBudget` |
| Runtime hook | `diceDetailRuntime` | `wellfoundDetailRuntime` | `simplifyDetailRuntime` |
| Scrape signal | `getScrapeContext()?.signal` | the same | the same |
| `applyDetail` | description, `descriptionComplete`, emails, `expiresAt` when `DICE_SEND_EXPIRES_AT` (read once per call, before the cache pass) | description, `descriptionComplete`, emails | description, `descriptionComplete`, emails, skills |
| URL | `job.jobUrl`; a job without one is skipped | `target.url` | `target.url` |
| Order, `fetchAllowed` | newest first; always allowed | newest first; the caller's flag | as given; the caller's flag |

## 6. Test plan

The fail-first rule is waived: this is a refactor, and every test below passes before and after.

- **Log-line pins, written and run before the refactor** (`dice.detail-log.spec.ts`, `wellfound.detail-log.spec.ts`, `simplifyjobs.detail-log.spec.ts`): each `X details:` line byte for byte for all fetched then all cached, a refusal stop, and a budget stop, plus the refusal's diagnostic text.
- **`packages/common/__tests__/detail-phase.spec.ts`**: the cache pass (hits applied, not fetched; `urlOf` `undefined` skipped), order (`newest-first` with ties and undated jobs; `as-given`), `fetchAllowed: false` (no fetch, `budget` not called), the budget count, the time budget (deadline from `runtime.now`, the Spec 10024 search deadline) and `budgetSignal` (passed to `get`; an abort stops the phase without counting a failure), challenge → `blocked` and stop, no parse → `unknown` and continue, refusal → stop, 404 and 410 → continue uncounted, another error → counted and continue, the summary diagnostic and the log line.
- **The three plugins' existing suites, unedited.**
- Then the type check, `test:core`, `test:scripts`, and `packages/common`. The change reaches `@ever-jobs/common`, so the wide plugin suites are left to CI (AGENTS.md §7).

## 7. Results

- **Pins, before the refactor** (at `c8e149ff7`): 3 suites, 9 tests, all passed. **After:** the same 9 passed.
- **The three plugins' suites, unedited:** before, with `packages/common`, 80 suites and 4,910 tests passed (5 skipped). The first version of the helper read `getScrapeContext` inside common and failed the three "stops when the scrape is aborted" tests, because those suites mock it in `@ever-jobs/common`; hence the `signal` field. After: the three plugins' 18 suites, 649 tests, passed.
- **`detail-phase.spec.ts`:** 16 tests passed.
- **`packages/common` and the three plugins together:** 81 suites, 4,926 passed (5 skipped).
- Type check clean; `test:core` 229 suites, 7,604 passed (2 suites and 10 tests skipped); `test:scripts` 34 suites, 497 passed.
- **Lines:** the plugins lose 274 lines and gain 58 (Dice −96 +18, Wellfound −95 +19, Simplify −83 +21). Common gains 141 (`detail-phase.ts` 140, the index 1) and a 263-line spec; the pins are 194 lines.
- The wide plugin suites are left to CI (AGENTS.md §7).
- **Review** (fresh reviewer, 0 critical; it found no behaviour change, comparing each old loop line by line): applied its minors. The pins now also check each line's logger name (`DiceDetail`, `WellfoundDetail`, `SimplifyJobsDetail`), shown failing with Dice's logger renamed. `newestFirst` and `statusOf` are not exported from `@ever-jobs/common`: the crawl index exports only `runDetailPhase` and its types. After: the three plugins and the common spec, 668 passed.
