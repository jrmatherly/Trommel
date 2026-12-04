# Docs and Rule Checks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. The owner chose subagent-driven execution on 2026-12-03. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the documents say what the code does, and turn four plugin rules that are only prose into tests that fail.

**Architecture:** Part A corrects text in place and adds two small drift tests, so a corrected number cannot rot unnoticed. Part B extends the fork-only `scripts/__tests__/plugin-registration.spec.ts`, which already reads the real plugin tree. Today's offenders go in one baseline file that the test only lets shrink.

**Tech Stack:** TypeScript, Jest (`npm run test:scripts`), Markdown, JSON. No new dependency.

**Spec:** `.specify/specs/10004-docs-rule-checks/` (Task 1 creates it). Findings: [the audit register](../2026-12-03-audit-findings.md), DOC-1 to DOC-5, RULE-1, RULE-2, RULE-4, RULE-5.

## What changes, and the order

| Task | Builds | Findings | Depends on | Upstream lines touched |
| --- | --- | --- | --- | --- |
| 1 | Spec folder 10004 | all | plan 1 (band row, `node_modules`) | 0 |
| 2 | Package layout check, two `tsconfig.json` files | RULE-5 | 1 | 0 (two new files) |
| 3 | Duplicate `companyDomains` host check | RULE-4 | 1 | 0 |
| 4 | Pacing check with a shrinking baseline | RULE-1 | 1 | 0 |
| 5 | Service spec and diagnostic check | RULE-2 | 4 (its baseline helper) | 0 |
| 6 | Rule files and `AGENTS.md` corrected, new checks named | DOC-4, DOC-5 | 2 to 5 | 3 (`AGENTS.md`) |
| 7 | `CONTRIBUTING.md`, README, five docs with stale counts, count floor test | DOC-1, DOC-2, DOC-5 | 1 | about 100 removed in `CONTRIBUTING.md`, 9 in `README.md`, 9 in `docs/` |
| 8 | `tool_manifest.json` corrected, drift test | DOC-3 | 1 | about 12 changed, about 65 added |

Tasks 2, 3, 4, 7 and 8 are independent of each other once Task 1 lands. This plan lands after plan 2, because plan 2 Task 14 adds service specs that change the Task 5 counts (see Task 4, "Counts"). It is independent of plan 3, except that plan 3 changes the image's docs defaults, which the manifest note in Task 8 describes. Nothing is committed until the owner approves this plan. Each task then ends in one commit.

Deferred, with the reason. RULE-3 (258 plugins set a browser User-Agent the client replaces) is dead configuration, harms no user, and removing it edits 258 upstream files that every later port would conflict with. RULE-6 (no linter) needs its own spec: a config choice, a baseline of existing warnings, and a CI job.

## Global Constraints

- Every command runs as `mise exec node@26 -- <command>` from the repo root. Never run a `*.e2e-spec.ts`. Never send a request to a real job site.
- TypeScript only under `apps/`, `packages/` and `scripts/`. A hook blocks `.js` and `.py` there. The baseline is JSON under `scripts/__tests__/fixtures/`.
- A number written into a document is re-measured with the command this plan names on the day of the edit. The figures here were measured on 2026-12-03 at `441f629d`.
- Each task that edits an upstream-owned file adds the row this plan gives to `docs/upstream-review/deviations.md` (columns `Upstream | Ours | Since | Verdict for an upstream change | Recorded in`). `Since` is the commit date.
- Every new file under `docs/` or `.specify/` gets a row in `docs/index.md`. Log entries go under the existing `## 2026-12-03` header of `docs/log.md` as a `###` section, or under a new dated header.
- `npm run lint:docs` passes after any change under `docs/` or `.specify/`.
- A commit message that names the read-only remote or the words the git guard matches is written to a file and passed with `git commit -F`.
- Conventional Commits, scope is the package or area (`scripts`, `docs`, `plugins`, `fork`).
- Perf box for every Part B task: metric is wall time of `npm run test:scripts`; baseline 339 tests in 9 s; the task fails at over 15 s. Re-measure the baseline before Task 2.

## Review Focus

Ways a baseline test goes wrong for a contributor. Each has a test or a written procedure in the task named.

1. **A ported upstream plugin legitimately waits in a browser page.** The pacing check fails it. Expected: the contributor can record an exception with a reason, and a reviewer sees it. Task 4 adds `PACING_ALLOWED`, a map of plugin id to reason in the spec file, and a test that every key still offends.
2. **Upstream renames an allowlisted plugin.** The old id reports as stale and the new id as a new offender. Expected: the failure message says a rename is a hand edit of one line. Task 4 puts that sentence in both failure messages.
3. **A delegate plugin has nothing of its own to test.** Expected: it still needs a spec, because a delegate still maps a failed request to a diagnostic. Only a plugin with no `src/*.service.ts` is skipped (none today). Task 5 asserts the skip rule.
4. **A spec mentions a diagnostic only in a comment or a test title.** `source-jobicy` does so today. Expected: it counts as not mentioning one. Task 5 strips comments and titles first and has a unit test for the stripper.
5. **A spec's only mention is `expect(res.diagnostics).toBeUndefined()` on the happy path.** `source-ats-dover` and `source-ats-clearcompany` do so today. Expected: not a pass. Task 5's regex excludes it.
6. **Someone regenerates the baseline to silence a new offender.** Expected: impossible by the documented command. Task 4's update mode only removes entries. Adding one is a hand edit that shows in review.

---

### Task 1: Spec folder 10004

**Files:**
- Create: `.specify/specs/10004-docs-rule-checks/spec.md`, `plan.md`, `tasks.md`
- Modify: `docs/index.md`, `docs/log.md`

- [ ] **Step 1: Confirm plan 1 landed.** Run `grep -n '"start": 10000' .specify/ranges.json` and `test -d node_modules && echo ok`. Expected: one match and `ok`. If either fails, stop: this plan waits for plan 1.
- [ ] **Step 2: Write `spec.md`.** H1 `# Spec 10004: docs and rule checks`, then within 40 lines a table with rows `Spec ID | 10004`, `Status | Approved`, `Last updated | <date>`, `Plan | docs/plans/2026-12-03-plan-4-docs-rule-checks.md`. Sections: Problem (the nine findings, by ID), Scope (Tasks 2 to 8), Non-goals (RULE-3, RULE-6, changing the HTTP timeout, fixing any baselined offender), Contracts (the baseline file format and the four test names from Tasks 2 to 5), Test plan (the commands in each task).
- [ ] **Step 3: Write `plan.md`** with an H1, the same table, and one paragraph that points at this file. Write `tasks.md` with one checkbox per task here.
- [ ] **Step 4: Add one row to `docs/index.md`** in section 7 (Specs), in the form of the row for spec 1760: `| 10004 | [Docs and rule checks](../.specify/specs/10004-docs-rule-checks/spec.md) - [plan](../.specify/specs/10004-docs-rule-checks/plan.md) - [tasks](../.specify/specs/10004-docs-rule-checks/tasks.md) | Approved <date>. <one sentence> |`. Add `### Spec 10004: docs and rule checks` section under `## 2026-12-03` in `docs/log.md`.
- [ ] **Step 5: Verify.** Run `mise exec node@26 -- npm run lint:docs`. Expected: pass.
- [ ] **Step 6: Commit.** `docs(spec): add spec 10004 docs and rule checks`

Unit: `lint:docs`. Live: n/a, no behaviour. Perf: n/a.

### Task 2: Package layout check (RULE-5)

**Files:**
- Create: `packages/plugins/source-exa/tsconfig.json`, `packages/plugins/source-upwork/tsconfig.json`
- Modify: `scripts/__tests__/plugin-registration.spec.ts`, `docs/upstream-review/deviations.md`

**Interfaces:**
- Consumes: `pluginIds`, `PLUGINS` from the same file.
- Produces: nothing later tasks use.

- [ ] **Step 1: Write the failing test** in a new `describe('source plugin package layout')`:

```ts
it('has package.json, tsconfig.json and src/index.ts in the documented shape', () => {
  const problems = pluginIds.flatMap((id) => layoutProblems(id).map((p) => `${id}: ${p}`));
  expect(problems).toEqual([]);
});
```

`layoutProblems(id: string): string[]` returns one string per failed check: `package.json` exists, its `name` is `@ever-jobs/${id}`, its `main` is `src/index.ts`; `tsconfig.json` exists and its `extends` is `../../../tsconfig.base.json`; `src/index.ts` exists.

- [ ] **Step 2: Run it.** `mise exec node@26 -- npx jest --testPathPatterns scripts/__tests__/plugin-registration`. Expected: FAIL with exactly `source-exa: no tsconfig.json` and `source-upwork: no tsconfig.json`. Any other line is a finding the register missed. Report it and stop.
- [ ] **Step 3: Create the two `tsconfig.json` files.** Copy `packages/plugins/source-dice/tsconfig.json` and change `outDir` to `../../../dist/packages/source-exa` and `../../../dist/packages/source-upwork`.
- [ ] **Step 4: Run the test and the type check.** The jest command above: PASS. Then `NODE_OPTIONS=--max-old-space-size=4096 mise exec node@26 -- npx tsc --project tsconfig.typecheck.json --noEmit`: 0 errors.
- [ ] **Step 5: Add the deviation row.**

`| \`source-exa\` and \`source-upwork\` have no \`tsconfig.json\` | Each has one, in the shape of \`source-dice\`. \`scripts/__tests__/plugin-registration.spec.ts\` fails a source plugin without \`package.json\` (name, main), \`tsconfig.json\` (extends the base) or \`src/index.ts\` | <date> | If upstream adds either file, take upstream's and drop ours. | \`.specify/specs/10004-docs-rule-checks/spec.md\` |`

- [ ] **Step 6: Commit.** `test(scripts): fail a source plugin with an incomplete package layout`

Unit: the test above. Live: `mise exec node@26 -- npx tsc -p packages/plugins/source-exa/tsconfig.json --noEmit` exits 0, and the same for `source-upwork`. Perf: the suite box in Global Constraints.

### Task 3: Duplicate `companyDomains` host check (RULE-4)

**Files:**
- Modify: `scripts/__tests__/plugin-registration.spec.ts`

**Interfaces:**
- Consumes: `sources` from the same file; `normalizeCompanyHost(domainOrUrl: string): string` from `packages/common/src/utils/site-from-domain.ts`. This is the function `PluginRegistry.indexCompanyDomains` calls (`packages/plugin/src/registry/plugin-registry.service.ts:42`). Import it by relative path, `../../packages/common/src/utils/site-from-domain`, so the script suite does not load the HTTP client through the `@ever-jobs/common` barrel.
- Produces: `declaredHosts: { id: string; host: string }[]`.

- [ ] **Step 1: Write the tests** in `describe('companyDomains')`:

```ts
it('never claims one host from two plugins', () => {
  const owners = new Map<string, Set<string>>();
  for (const { id, host } of declaredHosts) owners.set(host, (owners.get(host) ?? new Set()).add(id));
  const clashes = [...owners].filter(([, ids]) => ids.size > 1).map(([host, ids]) => `${host}: ${[...ids].join(', ')}`);
  expect(clashes).toEqual([]);
});
it('finds the declarations', () => { expect(declaredHosts.length).toBeGreaterThan(100); });
```

`declaredHosts` comes from matching `/companyDomains\s*:\s*\[([^\]]*)\]/g` over each source file, taking each quoted string, passing it through `normalizeCompanyHost` and dropping an empty result, as the registry does. Measured today: 127 declarations, 133 strings, 132 distinct hosts, 0 clashes.

No test here checks that a declaration is an inline literal. `scripts/__tests__/company-domains-inline.spec.ts` already does that for `source-company-*`, and every declaration today is in a `source-company-*` plugin (`grep -l "companyDomains\s*:" packages/plugins/source-*/src/*.ts` lists no other prefix). A non-literal declaration in another plugin is not checked, and its hosts are missed by the clash test.

- [ ] **Step 2: Prove the test can fail.** Temporarily add `companyDomains: ['WWW.StokeSpace.com']` to `@SourcePlugin` in `packages/plugins/source-dice/src/dice.service.ts`. Run the jest command from Task 2. Expected: FAIL naming `stokespace.com` and two plugin ids. This shows the registry's normalisation is applied. Revert the edit with `git checkout -- packages/plugins/source-dice/src/dice.service.ts` and run again. Expected: PASS.
- [ ] **Step 3: Commit.** `test(scripts): fail two plugins that claim one company host`

Unit: the two tests. Live: Step 2. Perf: the suite box. The relative import compiles `site-from-domain.ts` and the `Site` enum, so compare the time to Task 2's.

### Task 4: Pacing check with a shrinking baseline (RULE-1)

**Files:**
- Create: `scripts/__tests__/fixtures/plugin-rules-baseline.json`
- Modify: `scripts/__tests__/plugin-registration.spec.ts`

**Interfaces:**
- Produces, for Task 5:

```ts
type Rule = 'pacing' | 'noServiceSpec' | 'noDiagnostic';
const BASELINE_FILE = path.join(__dirname, 'fixtures', 'plugin-rules-baseline.json');
const UPDATE = process.env.UPDATE_PLUGIN_RULES_BASELINE === '1';
/** Reads the rule's list. A missing file or key reads as []. In update mode first rewrites the file
 *  (creating `fixtures/` with `fs.mkdirSync(..., { recursive: true })`, which does not exist today):
 *  a missing key gets `now`, an existing key keeps only ids still in `now`. */
function baselineFor(rule: Rule, now: string[]): string[];
function describeBaselinedRule(rule: Rule, title: string, now: string[]): void;
```

**Regenerate command** (plan 2 Task 14 calls it too): `UPDATE_PLUGIN_RULES_BASELINE=1 mise exec node@26 -- npx jest --testPathPatterns scripts/__tests__/plugin-registration`.

**Counts.** Every count below was measured at `441f629d`. Plan 2 lands first, so re-measure with the command each step names, record the number in the commit body, and report a difference instead of forcing it. Plan 2 Task 14 adds a service spec to `source-careerbuilder`, `source-monster`, `source-dice`, `source-careerjet`, `source-ats-eploy` and `source-ats-skeeled` (none has one today) and a diagnostic test to `source-simplyhired` (whose spec has none today). After it, expect pacing 65 (it adds no sleep), `noServiceSpec` 240, and `noDiagnostic` 68 if the new CareerJet spec asserts on a diagnostic or 69 if it only tests the id (its Task 14 test is about the id).

`describeBaselinedRule` registers two tests named `${title}: no new offender` and `${title}: the baseline lists no plugin that has stopped offending`. Each asserts a difference of the two lists `toEqual([])`. On failure the first prints: `New offender. Fix the plugin. If this is an allowlisted plugin that upstream renamed, rename its line in scripts/__tests__/fixtures/plugin-rules-baseline.json by hand.` The second prints: `Remove these lines: UPDATE_PLUGIN_RULES_BASELINE=1 npx jest --testPathPatterns scripts/__tests__/plugin-registration`.

**Decisions:**
- File format: one JSON object with the three keys, each a sorted array of plugin ids, written with `JSON.stringify(value, null, 2) + '\n'`.
- The pattern is `/\brandomSleep\b|setTimeout\(\s*resolve\b|\.waitForTimeout\(/`, tested against the existing `sources` list (every `.ts` file directly in a plugin's `src/`). No source plugin has a `.ts` file deeper than that (`find packages/plugins/source-*/src -mindepth 2 -name '*.ts'` prints nothing), so `sources` is not made recursive. `\brandomSleep\b` catches an import as well as a call. Every `setTimeout(` in plugin source today is a `setTimeout(resolve, ms)` pause (22 lines in 22 plugins), so an abort timer written another way is not caught.
- Browser waits. `waitForTimeout` is a fixed sleep and counts as an offence. No plugin uses it today. `waitForSelector`, `waitForLoadState` and `waitForResponse` wait for an event and are not matched. A port that needs a fixed wait is added to `PACING_ALLOWED: Record<string, string>` in the spec file with its reason. That map is for decisions and the baseline is for debt.
- Not checked: a hand-written retry loop (ashby, adp, tesla, google). No regex separates one from a pagination loop. It stays a `plugin-reviewer` item.

- [ ] **Step 1: Write the tests.**

```ts
const PACING = /\brandomSleep\b|setTimeout\(\s*resolve\b|\.waitForTimeout\(/;
const PACING_ALLOWED: Record<string, string> = {};
const pacingNow = [...new Set(sources.filter(({ text }) => PACING.test(text)).map(({ id }) => id))].sort();

describeBaselinedRule('pacing', 'no sleep, private delay or fixed browser wait in plugin source',
  pacingNow.filter((id) => !(id in PACING_ALLOWED)));
it('keeps PACING_ALLOWED honest', () => {
  expect(Object.keys(PACING_ALLOWED).filter((id) => !pacingNow.includes(id))).toEqual([]);
});
```

- [ ] **Step 2: Implement `baselineFor` and `describeBaselinedRule`, then run the jest command from Task 2.** Expected: FAIL on `no new offender`, listing every pacing offender, because the missing file reads as an empty baseline. (Run before the helpers exist, the file fails to compile with `Cannot find name 'describeBaselinedRule'`, which proves nothing.)
- [ ] **Step 3: Generate the baseline** with the regenerate command. Expected: `scripts/__tests__/fixtures/` and the file exist, and `pacing` has 65 ids at `441f629d` (re-measure, see Counts). Cross-check with `grep -rlE '\brandomSleep\b|setTimeout\(\s*resolve\b|\.waitForTimeout\(' packages/plugins/source-*/src | awk -F/ '{print $3}' | sort -u | wc -l` (65 on 2026-12-03, of which 48 name `randomSleep` and 46 call it). A different number is reported, not forced.
- [ ] **Step 4: Run without the variable.** Expected: PASS.
- [ ] **Step 5: Prove both directions.** Add `await new Promise((resolve) => setTimeout(resolve, 5));` inside `scrape` in `packages/plugins/source-remoteok/src/remoteok.service.ts` (confirm first that `source-remoteok` is not in the baseline; pick another clean plugin if it is). Run: FAIL on `no new offender` naming it. Revert. Then delete one real id from the `pacing` array by hand and add the fake id `source-does-not-exist`. Run: FAIL on `no new offender` naming the deleted id and on `stopped offending` naming the fake one. Run the update command: the fake id is gone and the deleted id is not restored. Put the deleted line back by hand and confirm the count from Step 3.
- [ ] **Step 6: Commit.** `test(scripts): fail a new sleep or delay in a source plugin`

Unit: the three tests. Live: Step 5. Perf: the suite box.

### Task 5: Service spec and diagnostic check (RULE-2)

**Files:**
- Modify: `scripts/__tests__/plugin-registration.spec.ts`, `scripts/__tests__/fixtures/plugin-rules-baseline.json`

**Interfaces:**
- Consumes: `describeBaselinedRule`, `pluginIds`, `PLUGINS`.
- Produces: `stripNonCode(text: string): string`.

**Decisions:**
- "Has a service spec" means at least one file `__tests__/*.service.spec.ts`. The file name is not matched to the service file name, because `source-ats-successfactors` ships `successfactors-csb.service.spec.ts` for `successfactors.service.ts`.
- A plugin with no `src/*.service.ts` is skipped. None exists today (1,961 of 1,961 have one), so the skip costs nothing and a future helper-only package does not fail.
- "Mentions a diagnostic" is decided on the concatenated service specs after `stripNonCode`, with

```ts
const DIAGNOSTIC = /\bdiagnostics?\b(?!\??\)\s*\.(toBeUndefined|toBeNull|toBeFalsy)\()/;
```

  The lookahead refuses a spec whose only mention asserts there is none. `stripNonCode` removes block comments, line comments that start a line or follow whitespace (so `https://` survives), and the first string argument of `it(`, `test(` and `describe(` with any `.each`, `.only` or `.skip` suffix. Stripping can only make the check stricter.
- Known false pass that remains: a spec that reads `diagnostics` in a helper and never asserts on it. The rule's full wording ("asserts the diagnostic reason") stays a `plugin-reviewer` item.

- [ ] **Step 1: Write the tests.**

```ts
describe('stripNonCode', () => {
  it('drops comments and test titles, keeps code and URLs', () => {
    const src = [
      "// diagnostics in a comment",
      "/* diagnostics in a block */",
      "it('returns diagnostics', () => {",
      "  const url = 'https://x.test/a'; expect(res.jobs).toEqual([]);",
      "});",
    ].join('\n');
    const out = stripNonCode(src);
    expect(out).not.toMatch(/diagnostics/);
    expect(out).toContain('https://x.test/a');
  });
  it('does not count an assertion that there is no diagnostic', () => {
    expect(DIAGNOSTIC.test('expect(res.diagnostics).toBeUndefined();')).toBe(false);
    expect(DIAGNOSTIC.test("expect(res.diagnostics?.reason).toBe('blocked');")).toBe(true);
  });
});
describeBaselinedRule('noServiceSpec', 'every source plugin has __tests__/*.service.spec.ts', withoutServiceSpec);
describeBaselinedRule('noDiagnostic', 'every service spec asserts on a diagnostic', specsWithoutDiagnostic);
```

- [ ] **Step 2: Implement `stripNonCode`, `withoutServiceSpec` and `specsWithoutDiagnostic`, then run.** Expected: the `stripNonCode` tests pass, and both new rules FAIL on `no new offender`, because their keys are missing and read as empty.
- [ ] **Step 3: Run the regenerate command from Task 4.** Counts at `441f629d`: `noServiceSpec` 246 (26 of them have no `__tests__` directory at all), `noDiagnostic` 69. After plan 2 Task 14 expect 240 (22 without `__tests__`) and 68 or 69, as Task 4's Counts explains. Re-measure and record. The register's 69 already counts `source-ats-dover` and `source-ats-clearcompany`, refused by the lookahead. `pacing` must hold the count Task 4 recorded: update mode never grows a list.
- [ ] **Step 4: Run without the variable.** Expected: PASS.
- [ ] **Step 5: Prove it.** Move `packages/plugins/source-linkedin/__tests__/linkedin.service.spec.ts` to a scratch directory with `mv`. Run: FAIL on `no new offender` naming `source-linkedin`. Move it back. Run: PASS. Then check that `source-jobicy` is in `noDiagnostic`: its only mention is a comment at line 47 of its spec.
- [ ] **Step 6: Commit.** `test(scripts): fail a source plugin with no service spec or no diagnostic assertion`

Unit: the tests above. Live: Step 5. Perf: the suite box. This task reads 1,715 spec files, 14 MB. A Node script doing the same read and regex took under 1.5 s on 2026-12-03.

### Task 6: Rule files and `AGENTS.md` (DOC-4, DOC-5), and naming the new checks

**Files:**
- Modify: `.claude/rules/plugins.md`, `.claude/rules/performance.md`, `docs/REPO_LAYOUT.md`, `AGENTS.md`, `CLAUDE.md`, `docs/upstream-review/deviations.md`, `docs/log.md`

In every case below the document is wrong and the code is right. Re-run each check before editing.

- [ ] **Step 1: `.claude/rules/plugins.md:72-73`.** Check: `ls -d packages/plugins/*/ | grep -v /source-` lists 8 directories and neither `store-postgres` nor `ai-classifier`. Replace the examples with `` `dedup-hybrid`, `merge-default`, `store-postgres-prisma`, `career-level-classifier` ``.
- [ ] **Step 2: `.claude/rules/plugins.md`, name the checks.** In `## Registration` extend the `plugin-registration.spec.ts` bullet: it also fails on an incomplete package layout and on two plugins claiming one `companyDomains` host. In `## Crawl policy` add: "A new `randomSleep`, `setTimeout(resolve` pause or `waitForTimeout` in plugin source fails `npm run test:scripts`. The plugins that already have one are listed in `scripts/__tests__/fixtures/plugin-rules-baseline.json`, which only shrinks. A hand-written retry loop is not detected." In `## Tests` add: "A new plugin without `__tests__/*.service.spec.ts`, or whose spec never asserts on `diagnostics`, fails the same suite. When you fix a baselined plugin, run `UPDATE_PLUGIN_RULES_BASELINE=1 npx jest --testPathPatterns scripts/__tests__/plugin-registration` to remove its line."
- [ ] **Step 3: `.claude/rules/performance.md:17` (timeouts).** Check: `grep -n "opts.timeout ?? 60" packages/common/src/http/http-client.ts` (line 1122) and `grep -n "connectTimeout" packages/common/src/http/http-client.ts` (no match). New text: "**Timeouts.** `HttpClient` applies one total timeout per request: 60 s unless the client is built with a `timeout` option (in seconds). There is no separate connect timeout. Whether to lower the default is an open decision in `docs/questions.md`."
- [ ] **Step 4: `.claude/rules/performance.md:18` (caching).** Check: `grep -rn getCacheTTL apps packages` (no match) and `grep -n "cache.expirySec" apps/api/src/cache/cache.service.ts` (default 3600). New text: "**Caching.** One TTL for every source, `cache.expirySec`, 3600 s by default. Redis when a Redis URL is set, in-memory otherwise. There is no per-source override." The "5-min" default is also wrong. The register does not list it.
- [ ] **Step 5: `.claude/rules/performance.md:29` (JSON).** Check: `grep -rln "from 'zod'" packages apps --include='*.ts' | grep -v __tests__`. On 2026-12-03 `packages/models` has one hit, `src/schemas/canonical-job.schema.ts`. New text: "**JSON.** Request DTOs are validated with `class-validator`. `zod` is used for the canonical job schema (`packages/models/src/schemas/`). Parse an external payload defensively before reading fields."
- [ ] **Step 6: `docs/REPO_LAYOUT.md:35-42`.** Replace the feature-plugin lines of the tree with what `ls packages/plugins | grep -v '^source-'` prints: `dedup-*/`, `merge-*/`, `store-*/  # persistence (memory, SQLite via Drizzle, Postgres via Prisma)`, `liveness-*/`, `legitimacy-*/`, `career-level-*/`. Remove the `export-*/` line. Keep `ai-*/` and `ui-*/` only if still marked `(future)`. Change the `models/` comment to `# DTOs (class-validator), enums, interfaces`.
- [ ] **Step 7: `AGENTS.md`.** Line 41: `under \`docs/specs/\` (or \`.specify/specs/\`)` becomes `under \`.specify/specs/\``. Line 93 becomes "There is no `docs/specs/` mirror. `.specify/specs/` is the only location." Line 124: the Smoke row's location becomes `apps/api/__tests__/health.e2e-spec.ts` (check with `ls apps/api/__tests__`). Update the `_Last revised_` line.
- [ ] **Step 8: `CLAUDE.md`, "Enforced, not advised".** Replace the last bullet with: "`scripts/__tests__/plugin-registration.spec.ts` fails on an unregistered source plugin, a plugin that imports another plugin or its own HTTP client, a `console.log` in plugin source, an incomplete package layout, a `companyDomains` host claimed twice, and, for any plugin not in `scripts/__tests__/fixtures/plugin-rules-baseline.json`, a sleep or private delay, a missing service spec, or a service spec with no diagnostic assertion."
- [ ] **Step 9: Record the decision.** Add to `docs/questions.md` the next free `Q-` number: "HTTP timeout: the rule said 3 s connect and 12 s total, the code uses 60 s total and no connect timeout (`packages/common/src/http/http-client.ts:1122,1148`). A search runs 64 sources at a time under a 120 s deadline (SEC-9), so one slow host can hold a slot for half the deadline. Options: A keep 60 s and the corrected rule (default, no behaviour change). B lower the default to 12 s in `HttpClient`, a deviation that changes every plugin. C keep 60 s and set `timeout` per plugin where a site is known to be fast." Record A as the answer, decided by the owner on 2026-12-03 (register, "Owner decisions", item 9), to be revisited once the concurrent-search limit of plan 2 Task 7 is in place and measured.
- [ ] **Step 10: Deviation rows.** Extend the existing row 15 (`plugin-registration.spec.ts`) in place with: "Since <date> it also fails on package layout, a duplicate `companyDomains` host, and, against a shrinking baseline (`scripts/__tests__/fixtures/plugin-rules-baseline.json`), a new sleep, a missing service spec and a spec with no diagnostic assertion. A ported plugin that fails one is fixed in the port, not baselined." Add one row:

`| \`AGENTS.md\` names \`docs/specs/\` (absent) and a \`health/\` test directory (a file) | Both corrected | <date> | Keep ours when a port touches §2, §4 or §7. | \`AGENTS.md\` |`

- [ ] **Step 11: Verify and commit.** `mise exec node@26 -- npm run lint:docs`: pass. Each check command in Steps 1 to 7 still prints what the new text says. Commit: `docs(fork): correct the rule files and name the new plugin checks`

Unit: `lint:docs`. Live: n/a, text only. Perf: n/a.

### Task 7: `CONTRIBUTING.md`, README and the architecture docs (DOC-1, DOC-2, DOC-5)

**Files:**
- Modify: `CONTRIBUTING.md`, `README.md:14,204,282,328,1351,1357,1450-1452`, `docs/ARCHITECTURE_OVERVIEW.md:36,58`, `docs/PLUGIN_ARCHITECTURE.md:5,20,38`, `docs/FAQ.md:71`, `docs/CLI.md:3,138`, `docs/PRD_NEW_JOB_SOURCES.md:287`, `scripts/__tests__/plugin-registration.spec.ts`, `docs/upstream-review/deviations.md`

**Decisions:**
- `CONTRIBUTING.md` had 0 upstream commits in 90 days, so it is rewritten as a pointer. `README.md` had 35, so it gets nine single-line edits and no restructuring.
- Counts are written as a floor, "more than 1,900 sources", plus a test that fails when the floor is no longer true or has fallen more than 500 behind. An exact figure would be stale after the next port.

- [ ] **Step 1: Measure.**

| Quantity | Command | 2026-12-03 |
| --- | --- | --- |
| `Site` values | `grep -cE '^\s*[A-Z0-9_]+\s*=' packages/models/src/enums/site.enum.ts` | 1,961 |
| Source plugin directories | `find packages/plugins -maxdepth 1 -type d -name 'source-*' \| wc -l` | 1,961 |
| ATS, company | the same with `-name 'source-ats-*'`, `-name 'source-company-*'` | 186, 1,661 |
| Modules in `ALL_SOURCE_MODULES` | `grep -cE "^import \{ \w+ \} from './source-" packages/plugins/index.ts` | 1,960 |
| Sources wired into the CLI | `grep -cE "from '@ever-jobs/source-" apps/cli/src/cli.module.ts` | 158 |
| Sources in the MCP catalogue | count of `{ name:` lines in the `SOURCES` array of `apps/mcp/src/tools.ts` | 158 |

- [ ] **Step 2: Write the failing test** in `describe('source plugin registration')`:

```ts
it('documents a source count the tree still meets', () => {
  const text = ['README.md', 'docs/FAQ.md', 'docs/PLUGIN_ARCHITECTURE.md'].map(read).join('\n');
  const floors = [...text.matchAll(/more than ([\d,]+) sources/g)].map((m) => Number(m[1].replace(/,/g, '')));
  expect(floors.length).toBeGreaterThanOrEqual(4);
  for (const floor of floors) {
    expect(pluginIds.length).toBeGreaterThanOrEqual(floor);
    expect(pluginIds.length - floor).toBeLessThan(500);
  }
});
```

Run it. Expected: FAIL, `floors.length` is 0.

- [ ] **Step 3: Edit `README.md`.**
  - Line 14: `**160+ sources**` becomes `**more than 1,900 sources**`.
  - Line 204: `1 or all 160+ sources` becomes `1 or all of more than 1,900 sources`.
  - Line 328: `Search 160+ sources with filters` becomes `Search the 158 sources in the MCP catalogue with filters` (the MCP server and the CLI wire 158; use the number Step 1 measured).
  - Line 282: `≥ 18.x` becomes the major version plan 1 pinned (26 on 2026-12-03; read it from the toolchain file plan 1 added).
  - Line 1351: the command becomes `NODE_OPTIONS=--max-old-space-size=4096 npx tsc --project tsconfig.typecheck.json --noEmit`.
  - Line 1357: `npm run start:prod` becomes `npx nx run api:start:prod`. Check first: `grep -n '"start:prod"' apps/api/project.json` matches and `grep -c '"start:prod"' package.json` prints 0.
  - Lines 1450-1452 become: `3. Add your source plugin under \`packages/plugins/source-<name>/\`, following [CONTRIBUTING.md](CONTRIBUTING.md)` / `4. Implement \`IScraper\` and declare \`@SourcePlugin\`` / `5. Run \`npm run test:scripts\` and the plugin's own tests`.
- [ ] **Step 4: Rewrite `CONTRIBUTING.md`.** Keep the title, the first line and "Running Tests". Replace lines 5 to 95 and 113 to 127 with:

```markdown
## Adding a job source

A source is a plugin package under `packages/plugins/<plugin-id>/`. The id starts with `source-`, `source-ats-` or `source-company-`.

- The contract, the package layout, the four registration lines and the crawl rules are in [`.claude/rules/plugins.md`](.claude/rules/plugins.md).
- The step-by-step procedure, with the scaffolders that write most of it, is in [`.claude/skills/new-source-plugin/SKILL.md`](.claude/skills/new-source-plugin/SKILL.md).
- Sources are discovered through `PluginRegistry`. Do not add a source to `jobs.module.ts` or `jobs.service.ts`.
- Do not add a sleep or a rate delay. Pacing and retries live in `HttpClient`. See [`docs/CRAWL_POLICY.md`](docs/CRAWL_POLICY.md).

## Before you open a pull request

Run `npm run test:scripts` (registration, layout and rule checks), the plugin's tests with `npx jest --testPathPatterns 'packages/plugins/<plugin-id>/' --testPathIgnorePatterns e2e-spec`, and the type check from `CLAUDE.md`.

## Code style

File names are `kebab-case.ts`, classes `PascalCase`, methods `camelCase`. Import external packages first, then `@ever-jobs/*`, then relative paths. TypeScript only.
```

- [ ] **Step 5: Edit the stale counts in `docs/`.** Found with `grep -rnE '(160|65)\+|×160|\(160 |160 (sources|total|plugins)|\(107\)' docs --include='*.md'`, leaving out `docs/plans/`. One line each, no restructuring:
  - `docs/ARCHITECTURE_OVERVIEW.md:36` holds the box text and the comment: `│  │ (160 sources)  │  │   ← search (107) + ATS (38) + company (15) + analytics` becomes `│  │ (1,900+ srcs)  │  │   ← search, ATS and company plugins under packages/plugins/` (box part same width). Line 37 is the box border and is not touched.
  - `docs/ARCHITECTURE_OVERVIEW.md:58`: the row becomes `| Source modules (1,900+) | Search, ATS and company plugins, one package each |`.
  - `docs/FAQ.md:71` becomes `Currently **more than 1,900 sources**: search-based job boards, ATS integrations and company-specific scrapers.` followed by the line's existing README sentence, unchanged.
  - `docs/PLUGIN_ARCHITECTURE.md:5`: `for its 160+ job source scrapers` becomes `for more than 1,900 sources`. Line 20: `└── ... (160 total)` becomes `└── ... (one directory per source)`. Line 38: `Note over Reg: 160 plugins registered` becomes `Note over Reg: every module in ALL_SOURCE_MODULES registered`.
  - `docs/CLI.md:3`: `from 65+ job boards` becomes `from the sources wired into the CLI (\`apps/cli/src/cli.module.ts\`)`. Line 138: `Search all 65+ boards individually` becomes `Search every source the CLI wires, one at a time,`.
  - `docs/PRD_NEW_JOB_SOURCES.md:287`: `Search across 160+ sources` becomes `Search the sources in the MCP catalogue`.
  - Left stale on purpose: `docs/log.md`, `docs/questions.md`, `docs/SOURCE_ADOPTION_BACKLOG.md` and the spec rows in `docs/index.md`. They record what was true on their date. "160+ countries" in two index rows is not a source count.
- [ ] **Step 6: Verify.** The jest command from Task 2: PASS. `mise exec node@26 -- npm run lint:docs`: pass. `grep -nE '160\+|packages/source-|scraperMap|start:prod"|18\.x' README.md CONTRIBUTING.md` prints nothing. The grep from Step 5, restricted to the five files it edits, prints nothing. `grep -c "rate-delay" README.md` still prints 3: those are real CLI flags.
- [ ] **Step 7: Deviation row.**

`| \`CONTRIBUTING.md\` and the README describe \`packages/source-<name>/\`, a \`scraperMap\`, camelCase files, Node 18, \`npm run start:prod\`, and "160+" sources | \`CONTRIBUTING.md\` points at \`.claude/rules/plugins.md\` and the \`new-source-plugin\` skill. The README says "more than 1,900 sources" (held by a test in \`plugin-registration.spec.ts\`), and nine lines are corrected. Nine lines in \`docs/ARCHITECTURE_OVERVIEW.md\`, \`docs/PLUGIN_ARCHITECTURE.md\`, \`docs/FAQ.md\`, \`docs/CLI.md\` and \`docs/PRD_NEW_JOB_SOURCES.md\` drop the count or state the floor | <date> | Take an upstream README change and re-apply any of the nine lines it reverts. Keep our \`CONTRIBUTING.md\` unless upstream rewrites it to the plugin layout. | \`.specify/specs/10004-docs-rule-checks/spec.md\` |`

- [ ] **Step 8: Commit.** `docs: correct the contributing guide and the source counts`

Unit: the floor test. Live: follow the new `CONTRIBUTING.md` as a reader. Every path it links exists (`ls` each) and both commands it names run and pass. Perf: n/a for the text; the floor test reads one file.

### Task 8: `tool_manifest.json` (DOC-3)

**Files:**
- Modify: `tool_manifest.json`, `docs/upstream-review/deviations.md`
- Create: `scripts/__tests__/tool-manifest.spec.ts`

**Decision:** hand-correct, do not generate. `grep -rIl tool_manifest . --exclude-dir=node_modules --exclude-dir=.git` finds no runtime reader: only docs and `apps/mcp/__tests__/tool-manifest.spec.ts`, which checks `jobType`, the `crawl` fields and some output fields. A generated list of 1,961 sites would add a manifest diff to every plugin port for a file nothing loads. A drift test gives the same guarantee for the parts that were wrong.

- [ ] **Step 1: Write the failing test.**

```ts
describe('tool_manifest.json drift', () => {
  it('advertises every ScraperInputDto field except the server-only ones', () => {
    expect(Object.keys(manifest.input_schema.properties).sort()).toEqual(dtoFields.filter((f) => !SERVER_ONLY.has(f)).sort());
  });
  it('lists only sites that exist in the Site enum', () => {
    expect(listedSites.filter((s) => !siteValues.has(s))).toEqual([]);
  });
  it('lists exactly the routes the API controllers declare', () => {
    expect([...manifest.usage.api.endpoints].sort()).toEqual(controllerRoutes.sort());
  });
  it('does not state a stale source count or the old docs path', () => {
    const text = JSON.stringify(manifest);
    expect(text).not.toMatch(/65\+ (sources|job boards)/);
    expect(text).not.toContain('/api/docs');
  });
  it('advertises the pagination and dedup output fields', () => {
    for (const key of ['deduped', 'raw_count', 'dedup_metrics', 'per_source', 'per_source_summary', 'total_pages', 'current_page', 'page_size', 'next_page', 'previous_page']) {
      expect(manifest.output_schema.properties).toHaveProperty(key);
    }
  });
});
```

`dtoFields` comes from `getMetadataStorage().getTargetValidationMetadatas(ScraperInputDto, '', true, false)`, the way the existing MCP test reads `CrawlPolicyDto`. This yields 42 fields at `441f629d` (run against the tree with `ts-node`). `SERVER_ONLY = new Set(['caCert'])`: the REST path deletes a caller's `caCert` (`apps/api/src/jobs/search-input.ts:127`). `clientIp` is a caller field (`scraper-input.dto.ts:219-221`, read only by `source-careerjet`), so it is advertised. `controllerRoutes` is built by regex from every `apps/api/src/**/*.controller.ts`: the `@Controller(...)` argument joined to each `@Get|@Post|@Put|@Patch|@Delete(...)` argument, as `METHOD /path`. An empty or absent argument is an empty segment: join the non-empty segments with `/` and prefix one `/`. So `@Controller('metrics')` with `@Get()` is `GET /metrics`, and `@Controller()` with `@Get('health')` is `GET /health`. The app sets no global prefix (`apps/api/src/main.ts`). Reading the OpenAPI document instead needs `NestFactory.create` with every source module, which is too slow for this suite. `siteValues` is read from `site.enum.ts` with `/=\s*'([^']+)'/g`.

- [ ] **Step 2: Run it.** `mise exec node@26 -- npx jest --testPathPatterns scripts/__tests__/tool-manifest`. Expected: FAIL on four tests. The sites test passes today (65 listed, all valid).
- [ ] **Step 3: Edit `tool_manifest.json`.**
  - `description` and the first `features` line: "65+" sources becomes "more than 1,900". Leave "65+ countries".
  - Add `"supported_sites_note": "Examples only. The full list is the Site enum in packages/models/src/enums/site.enum.ts."` next to `supported_sites`.
  - `usage.api.docs` becomes `http://localhost:3001/docs` (Scalar) and add `"openapi_ui": "http://localhost:3001/swg"` (Swagger UI). These are the app defaults for a local run (`apps/api/src/config/configuration.ts:308,314`, `SWAGGER_PATH` and `SCALAR_PATH`). They are not true everywhere. `docker-compose.yml:48` sets `SWAGGER_PATH=api/docs`, and the API image turns both UIs off after plan 3 (before it, `Dockerfile:110` set `api/docs` too). So add `"docs_note": "App defaults for a local run. SWAGGER_PATH and SCALAR_PATH move them (docker-compose.yml sets SWAGGER_PATH=api/docs). The API image serves neither unless ENABLE_SWAGGER or ENABLE_SCALAR is true."` Keep the note free of the literal `/api/docs`, which the drift test refuses.
  - Add `usage.api.endpoints`. On 2026-12-03 the controllers declare: `POST /api/jobs/search`, `POST /api/jobs/analyze`, `GET /api/sources/health`, `POST /api/sources/:site/circuit/open`, `POST /api/sources/:site/circuit/reset`, `GET /api/sources/:site/crawl-policy`, `GET /health`, `GET /ping`, `GET /ready`, `GET /metrics`. Use what the test's regex finds.
  - Add the 16 missing inputs (42 DTO fields, less `caCert`, less the 25 the manifest has) with the type and description from each field's decorators and comment in `packages/models/src/dtos/scraper-input.dto.ts`: `clientIp`, `googleSearchTerm`, `distance`, `easyApply`, `offset`, `linkedinFetchCompanyDetails`, `requestTimeout`, `companyUrl`, `maxConcurrentCompanies`, `siteNumber`, `descriptionDepth`, `retries`, `retryDelay`, `retryBackoff`, `retryMaxDelay`, `auth`. Describe `auth` without an example value.
  - Add the ten output fields from `apps/api/src/jobs/jobs.controller.ts:518-550`, marking the five pagination fields "present only with `?paginate=true`".
- [ ] **Step 4: Run both manifest tests.** `mise exec node@26 -- npx jest --testPathPatterns 'tool-manifest'`. Expected: PASS for the new spec and for `apps/mcp/__tests__/tool-manifest.spec.ts`.
- [ ] **Step 5: Deviation row.**

`| \`tool_manifest.json\` says "65+" sources, points at \`/api/docs\`, names one endpoint and lacks 16 inputs and 10 output fields | Corrected by hand. Docs paths are the local-run defaults, with a note on compose and the image. \`scripts/__tests__/tool-manifest.spec.ts\` fails when an input field, a route or a listed site drifts from the code | <date> | Take upstream's manifest change, then run the test and restore whatever it reports. | \`.specify/specs/10004-docs-rule-checks/spec.md\` |`

- [ ] **Step 6: Commit.** `docs(manifest): correct tool_manifest.json and test it against the code`

Unit: the five tests. Live: this checks the local run only. With the API running locally with no `.env` override of the docs variables and auth off (the app default; plan 2 gates the docs behind the key when auth is on), `npx nx run api:start:dev`, `curl -s -o /dev/null -w '%{http_code}' localhost:3001/docs` and the same for `/swg` print 200, and `/api/docs` prints 404. Plan 3's own live box covers the image. Perf: the suite box. This spec imports `@ever-jobs/models`.

## Not in this plan

- RULE-3 and RULE-6: deferred, reasons at the top.
- Fixing any baselined plugin (at `441f629d`, 65 pacing, 246 without a spec, 69 without a diagnostic assertion). The baseline makes the debt visible and stops it growing. Paying it down is per-plugin work that conflicts with upstream ports.
- Changing the HTTP timeout. The owner decided to keep 60 s for now. Task 6 Step 9 records that answer.
- Hand-written retry loops in ashby, adp, tesla and google (part of RULE-1). Not detectable by pattern.
- `performance.md` lines on retries and the circuit breaker ("max 3 retries", "5 consecutive failures"). Not in the register and not checked here.
- Response schemas in OpenAPI and wiring more than 158 sources into the CLI and MCP server: features, deferred in the register.
- `docs/index.md` already has this plan's row.

## Unproven

- No Jest run was possible: the repo has no `node_modules` until plan 1 lands. Every count here comes from `grep`, `find` and a throwaway Node script that applies the same regexes. The suite's time after these tasks is an estimate from that script (under 1.5 s of file reading).
- The counts after plan 2 Task 14 (240, and 68 or 69) are arithmetic on its file list, not a run. Whether the CareerJet spec it adds mentions a diagnostic decides the second.
- Coverage and names were checked by reading. Every finding maps to a task in the table at the top. `describeBaselinedRule`, `baselineFor`, `BASELINE_FILE` and `UPDATE` come from Task 4 and are used in Task 5. `stripNonCode` and `DIAGNOSTIC` come from Task 5.
- That importing `site-from-domain.ts` by relative path in a script spec resolves `@ever-jobs/models` through `jest.config.js` without a slow compile.
- That `npx nx run api:start:prod` starts the API. The target exists in `apps/api/project.json:28`; it was not run.
- That the Node major plan 1 pins is 26. Task 7 reads it from plan 1's file.

## Review record

- P4-1 applied. `clientIp` is a caller field. Measured with class-validator metadata against the tree: 42 fields, so 16 inputs are added and `SERVER_ONLY` is `caCert` alone (Task 8, its deviation row, the task table).
- P4-2 applied. Task 7 Step 5 names line 36 for both the box text and the comment, and corrects nine lines in five docs found by grep. Historical records are listed as left stale, with the reason.
- P4-3 applied. The register says 69, and that figure already includes dover and clearcompany (Task 5 Step 3).
- P4-4 applied. The manifest's docs paths are labelled local-run defaults, with a note on compose and the image. The live box says it checks the local run only.
- P4-5 applied. Task 8 states the empty-argument rule and why the OpenAPI document is not used.
- P4-6 applied. (a) The rename is dropped and Task 4 reads `sources`. (b) Update mode creates `fixtures/`. (c) The helpers are implemented before the first run, and a missing file reads as empty. (d) Task 3's literal-form test is dropped as a duplicate of `company-domains-inline.spec.ts`.
- P4-7 applied, with one correction. After plan 2 Task 14 `noServiceSpec` is 240, but `noDiagnostic` is 68 only if the new CareerJet spec asserts on a diagnostic. Its Task 14 test is about the id, so 69 is as likely. The regenerate command is named once in Task 4.
- P4-8 applied. Task 1 adds one section 7 row in the form of spec 1760's.
- P4-9 applied. The landing order paragraph says this plan lands after plan 2 and depends on plan 3 only for the docs defaults.
- P4-10 applied. The self-review section is removed and its checks moved to Unproven.

## Corrections found when run (2026-12-04)

The task text above is left as written. These statements in it were wrong or open when the tasks ran:

- **Counts.** Measured with Jest at the time: the `pacing` baseline held 65 plugins, then 66 once the final review widened the pattern to the shared `sleep` helper and any `setTimeout(` (`source-ats-adp` joined). `noServiceSpec` is 240 and `noDiagnostic` is 68. `ScraperInputDto` has 42 fields, so the manifest gained 16 inputs; the API controllers declare 10 routes. `npm run test:scripts` went from 369 tests to 388.
- **Task 7.** Plan 3 had already corrected the README's Node line, so eight README lines changed, not nine.
- **Task 7.** The floor test's `.map(read)` would have thrown: `read` is variadic and `.map` passes the index as a second path. The test uses `.map((file) => read(file))`.
- **Task 8.** The Live step was not run, because no agent starts the API. The drift test reads the controllers instead.
- **Log.** The log sections went as `###` sections under one `2026-12-04` header, not one dated header per task.
- **Task 6.** The `docs/specs/` line was also removed from `docs/REPO_LAYOUT.md`, which named the same absent directory.
