# Plan 15: clean description text (Specs 10059 and 10060), for 0.13.2

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Status: done, closed 2026-12-11.** 0.13.2 (`v0.13.2` on `545d30708`) was released and deployed at 12:36 UTC 2026-12-11 (log runs 99 to 102). Written 2026-12-11 from `8910a8473`, on Assay's report of 2026-12-11 (its v0.3.31, `eef7231`) and the owner's go-ahead the same day. Its scope is Specs 10059 and 10060. Spec 10060 (Task 4) was added on 2026-12-11 on the owner's word, after home-cluster found every jobindex row in Assay stored as raw HTML. The session handoff's other follow-ups and open items stay there.

A fresh reviewer (`jstack:j-agent`, Fable) read the first draft the same day. Verdict: adopt with fixes, with two important and five minor findings, each checked against the code before it was applied:
- The regex helpers `stripHtmlTags` and `htmlToPlainText` leak the same text and serve far more plugins (821 and 260 files) than the two converters (277 and 8). They are now in scope (Task 3), with rules for case, self-closing tags, a missing closer and linear time.
- The source of Assay's card is not known. Trommel asked Assay on 2026-12-11. Assay answered that the finding was reproduced with a synthetic string and no production row was recorded, so the tests use synthetic inputs, including Assay's string (Task 1 Step 1).
- The red expectations now match the plan's own sample, including `<template>`, and all four converter cases are red.
- The list is typed `string[]`. (Corrected during Task 3: the reviewer's "no cast needed" failed the type check, so the converter casts once; see Global Constraints.)
- The local plugin slice now matches `template` and any case (72 plugins).
- Spec §3.3 records the accepted side effects (a `noscript` image, icon-only links, SVG `<text>`, escaped markup).
- Not taken: a `docs/questions.md` entry for `noscript`. The owner approved the plan, and spec §3.2 records the decision; no question stays open.

Execution (inline, 2026-12-11) and a fresh final review (`jstack:j-agent`, Fable): not ready, two important and five minor findings. Fixed, each with a test watched fail first: an index shift in `stripHtmlTags` on `İ` (ASCII-only lower-casing), the double decode in jobindex (`decodeHtmlEntitiesOnce`), and a closer without `>` that deleted the rest of the text (re-graded from minor, since it lost posting text). Deferred minors and every ruling are in log run 99.

**Goal:** (1) Descriptions built by Trommel's shared helpers no longer carry the contents of `script`, `style`, `svg`, `noscript` and `template` elements (an inline logo's SVG `<title>`, CSS, JavaScript, noscript fallbacks), with no API change. The helpers are `markdownConverter`, `plainConverter`, `stripHtmlTags` and `htmlToPlainText`. (2) jobindex's descriptions arrive as Markdown or plain text, not as HTML-as-text (Spec 10060).

**Architecture:** One exported list in `packages/common`. Both turndown services call `remove(list)`; `plainConverter` removes the elements with cheerio before reading text; `stripHtmlTags` removes each element with its contents in one linear pass before its tag regex, and `htmlToPlainText` gets the change through it.

**Tech Stack:** turndown 7.2.5, cheerio 1.2.0, Jest 30, ts-jest, Node 26 (`mise exec node@26 --`).

**Specs:** [`.specify/specs/10059-description-drop-non-content/spec.md`](../../../.specify/specs/10059-description-drop-non-content/spec.md), [`.specify/specs/10060-jobindex-decode-description/spec.md`](../../../.specify/specs/10060-jobindex-decode-description/spec.md)

## Global Constraints

- The list, exactly: `script`, `style`, `svg`, `noscript`, `template` (spec §3.1), typed `string[]` in `packages/common/src/utils/non-content-elements.ts`; the converter casts it once to `TurndownService.TagName[]`, because under `tsconfig.typecheck.json` turndown's `TagName` is `keyof HTMLElementTagNameMap` and the DOM types list `svg` under SVG tag names (TS2345 without the cast; turndown matches by node name at runtime). No other element.
- `descriptionFormat: "html"` output is unchanged (spec §3.5).
- `stripHtmlTags` stays linear in its input: no regex that backtracks across the whole text, and a missing closer is searched for once per element name, not once per opener.
- No new dependency. No change to the Spec 1698 rules or `tidyMarkdown`.
- Never run the whole Jest suite. Run the type check (`NODE_OPTIONS=--max-old-space-size=4096`), `test:core`, `test:scripts`, the 72 plugin suites named in Task 3, and `lint:docs`. The other plugin suites are left to CI.
- One live request in the whole plan: Task 4 Step 1's jobindex feed GET (Spec 10060 §3.2), after robots.txt, with the honest default User-Agent. No `/api/jobs/search`. Every other input is synthetic.
- Commits are signed. Push and tag each need the owner's own yes.

## Review Focus

1. **Both turndown services.** `markdownConverter` picks the stock service when `edgeSafe` is false (option or `EVER_JOBS_MARKDOWN_EDGE_SAFE`). Task 1 tests both.
2. **Turndown's rule order.** Turndown checks added rules and the CommonMark rules before `remove` rules. No rule matches these five tags today; a later `addRule` with a broad filter would shadow `remove`. The red cases catch that.
3. **`stripHtmlTags` edge cases and cost.** Self-closing `<svg/>` must not swallow text up to a later `</svg>`; an opener with no closer keeps today's output; 100,000 unclosed `<script>` openers finish in under a second. Task 1 Step 2 pins each.
4. **Reach.** `stripHtmlTags` serves 821 plugin files, and some pass other fields through it. Any field holding one of the five elements loses its contents, which is the intent (spec §5).
5. **Plugin fixtures that encoded the leak.** A plugin spec whose expected text holds SVG, CSS or script text fails after the change. That expectation is wrong today; update it and list it in the log entry.

---

### Task 1: The red cases

**Files:**
- Modify: `packages/common/__tests__/description-converter.spec.ts` (import `plainConverter`; a new `describe('non-content elements (Spec 10059)')`)
- Create: `packages/common/__tests__/html-utils.spec.ts`

`const NON_CONTENT_SAMPLE = '<p>Hi</p><svg><title>Logo</title><path d="M0"/></svg><style>.a{}</style><script>x=1</script><noscript>nojs</noscript><template>t</template><p>End</p>'` in both files.

- [x] **Step 1: Converter cases.**
  - `markdownConverter(NON_CONTENT_SAMPLE)` → `'Hi\n\nEnd'`
  - `markdownConverter(NON_CONTENT_SAMPLE, { edgeSafe: false })` → `'Hi\n\nEnd'`
  - `plainConverter(NON_CONTENT_SAMPLE)` → `'HiEnd'`
  - `markdownConverter('<p>Apply <svg><title>x</title></svg>now <b>here</b></p>')` → `'Apply now **here**'`
  - Assay's string: `markdownConverter('<svg><title>Company logo</title><path d="M12 0"/></svg> ACME hires.')` → `'ACME hires.'`

- [x] **Step 2: Regex helper cases.**
  - `stripHtmlTags(NON_CONTENT_SAMPLE)` → `'HiEnd'`
  - `htmlToPlainText(NON_CONTENT_SAMPLE)` → `'Hi\nEnd'`
  - `stripHtmlTags('<SCRIPT>x</SCRIPT>a')` → `'a'`
  - `stripHtmlTags('<svg/>keep<svg><title>t</title></svg>')` → `'keep'`
  - `stripHtmlTags('<script>no closer')` → `'no closer'`
  - `stripHtmlTags('<svg-icon>Apply</svg-icon> now<svg>x</svg>')` → `'Apply now'`
  - `stripHtmlTags('<b>a</b>')` → `'a'`
  - `stripHtmlTags('<script>'.repeat(100_000))` returns `''` in under 1,000 ms

- [x] **Step 3: Run red.**

```bash
mise exec node@26 -- npx jest packages/common/__tests__/description-converter.spec.ts packages/common/__tests__/html-utils.spec.ts
```

Expected: the five converter cases fail (today `'Hi\n\nLogo.a{}x=1\n\nnojs\n\nEnd'`, the same with `edgeSafe: false`, `'HiLogo.a{}x=1nojstEnd'` `'Apply xnow **here**'` and Assay's string with `Company logo` left in). Of the regex cases, the sample, uppercase and self-closing cases fail; the missing-closer, ordinary-tag and timing cases pass today and must keep passing. Every older case passes.

### Task 2: The converters (green)

**Files:**
- Modify: `packages/common/src/converters/description-converter.ts`

- [x] **Step 1: Change the converters.**
  - Create `packages/common/src/utils/non-content-elements.ts` exporting `NON_CONTENT_ELEMENTS: string[] = ['script', 'style', 'svg', 'noscript', 'template']`. It is not added to the utils barrel: no caller outside `packages/common` needs it.
  - In the converter, `const TURNDOWN_REMOVE = NON_CONTENT_ELEMENTS as TurndownService.TagName[]` with a one-line why, and `.remove(TURNDOWN_REMOVE)` on the stock `turndownService` and inside `createEdgeSafeTurndownService`.
  - In `plainConverter`, `$(NON_CONTENT_ELEMENTS.join(',')).remove()` before `$.text()`.

- [x] **Step 2: Run** the Task 1 Step 3 command. Expected: the converter cases pass.

### Task 3: The regex helpers (green)

**Files:**
- Modify: `packages/common/src/utils/html-utils.ts`

- [x] **Step 1: Change `stripHtmlTags`.** Before the existing `/<[^>]*>/g` replace, remove each `NON_CONTENT_ELEMENTS` element with its contents:
  - Find openers with a global regex for `<(script|style|svg|noscript|template)(?=[\s/>])[^>]*>`; the lookahead keeps `<svg-icon>` out. Skip one whose `>` is preceded by `/` (self-closing).
  - For each opener, find the matching `</name` followed by whitespace or `>` with `indexOf` on a lower-cased copy, starting after the opener, then the `>` that ends it. The first closer ends the element (a same-name nested element keeps its tail; a `shortcut:` comment says so).
  - If no closer is found for a name, record it and leave that opener and every later opener of the same name to the tag regex.
  - Import the list from `non-content-elements.ts`, not from the converter module, so the regex helpers do not load turndown and cheerio.

- [x] **Step 2: Run** the Task 1 Step 3 command and `packages/common/__tests__/html-entities.spec.ts`. Expected: every case passes.

- [x] **Step 3: Run the plugin suites most likely to move.** The list was made on 2026-12-11 with:

```bash
rtk bypass grep -rliE '<(svg|style|script|noscript|template)([[:space:]>/]|$)' packages/plugins/*/__tests__ | awk -F/ '{print $3}' | sort -u
```

It gives 72 plugins. Run them in one slice, without their live e2e specs:

```bash
mise exec node@26 -- npx jest --maxWorkers=8 --testPathIgnorePatterns e2e-spec --testPathPatterns "packages/plugins/($(rtk bypass grep -rliE '<(svg|style|script|noscript|template)([[:space:]>/]|$)' packages/plugins/*/__tests__ | awk -F/ '{print $3}' | sort -u | paste -sd'|' -))/"
```

Expected: all pass. A failure whose expected text holds the removed content is fixed in the test's expectation and listed for the log; any other failure stops the task.

- [x] **Step 4: Run the wide checks.**

```bash
NODE_OPTIONS=--max-old-space-size=4096 mise exec node@26 -- npx tsc --project tsconfig.typecheck.json --noEmit
mise exec node@26 -- npm run test:core
mise exec node@26 -- npm run test:scripts
```

Expected: type check exit 0; both suites green.

### Task 4: jobindex decodes its description (Spec 10060)

**Files:**
- Create: `packages/plugins/source-jobindex/__tests__/fixtures/jobindex-rss.xml`
- Create: `packages/plugins/source-jobindex/__tests__/jobindex.service.spec.ts`
- Modify: `packages/plugins/source-jobindex/src/jobindex.service.ts`
- Modify: `scripts/__tests__/fixtures/plugin-rules-baseline.json` (drop `source-jobindex` from `noServiceSpec`)

- [x] **Step 1: Capture the fixture.** Fetch `https://www.jobindex.dk/robots.txt` with the honest UA and check that `/jobsoegning` is allowed for `*` and for `Trommel`. If it is, one GET of `https://www.jobindex.dk/jobsoegning?format=rss&q=udvikler` with the same UA. Cut the response to the channel header and two items, and save it. Record in the ledger whether `<description>` is CDATA or entity-escaped. If robots.txt disallows the path, send nothing: build the fixture by hand in the escaped form with row 5788's shape, and record that.

```bash
UA='Mozilla/5.0 (compatible; Trommel/1.0; +https://github.com/jrmatherly/Trommel/blob/develop/docs/CRAWLER.md)'
curl -sS -A "$UA" https://www.jobindex.dk/robots.txt
```

- [x] **Step 2: Red.** The spec mocks `createHttpClient` as `cryptojobslist.service.spec.ts` does and feeds the fixture:
  - Markdown: each description has no `<div`, `<a ` or `<img` (any case) and no `\_`, and holds a word from the posting.
  - Plain: each description has no `<` followed by a letter.
  - HTML: each description has a real tag and no `&lt;`.
  - The second fixture item's salary icon (`<svg><title>Løn:</title>…</svg>`): the Markdown keeps `26-32.000 kr./md.` and drops `Løn:` (Spec 10059 on real data).
  - A rejected `get` with status 503 gives `jobs: []` and `diagnostics.reason` `fetch_error`.

```bash
mise exec node@26 -- npx jest packages/plugins/source-jobindex/__tests__/jobindex.service.spec.ts
```

Expected: the three format cases and the salary-icon case fail if the feed is escaped (the ledger's Step 1 note says which); the failure case passes. If the feed is CDATA and the format cases pass, stop and re-read Assay's rows: the cause is elsewhere.

- [x] **Step 3: Green.** In `mapJob`, `decodeHtmlEntitiesOnce(description)` (one pass; a new export of `html-utils.ts`) before the format branch. Run the spec: all pass. Then:

```bash
UPDATE_PLUGIN_RULES_BASELINE=1 mise exec node@26 -- npx jest --testPathPatterns scripts/__tests__/plugin-registration
mise exec node@26 -- npm run test:scripts
```

Expected: the baseline loses `source-jobindex` from `noServiceSpec` and nothing else; `test:scripts` passes.

### Task 5: Records and the commit

**Files:**
- Modify: `docs/log.md` (a new entry at the top, `## 2026-12-<dd> run <next> — Specs 10059 and 10060: clean description text`, taking the next free run number when written)
- Modify: `docs/index.md` (the plan 15, Spec 10059 and Spec 10060 rows: draft → done)
- Modify: `docs/upstream-review/deviations.md` (rows: the shared description helpers drop the five elements, Spec 10059; jobindex decodes its description, Spec 10060; both fork-only)
- Modify: `.specify/specs/10059-description-drop-non-content/{spec,plan,tasks}.md` and `.specify/specs/10060-jobindex-decode-description/{spec,plan,tasks}.md` (status `done`, ticks)
- Modify: this plan (ticks, status line)

- [x] **Step 1: Write the log entry.** It covers Assay's report (a synthetic reproduction, no production row); the before and after outputs from spec §1; the 72 plugin suites and any expectation changed; home-cluster's jobindex counts (455 of 455 raw HTML), the live request sent and the feed form found; and that the other plugin suites are left to CI.

- [x] **Step 2: Run** `mise exec node@26 -- npm run lint:docs`. Expected: no errors.

- [x] **Step 3: Review and commit.** Run `/simplify`, then `/code-review` on the staged diff, and apply the findings you can confirm. Then:

```bash
git add packages/common/src/converters/description-converter.ts packages/common/src/utils/html-utils.ts packages/common/src/utils/non-content-elements.ts packages/common/__tests__/description-converter.spec.ts packages/common/__tests__/html-utils.spec.ts packages/plugins/source-jobindex scripts/__tests__/fixtures/plugin-rules-baseline.json .specify/specs/10060-jobindex-decode-description docs/log.md docs/index.md docs/upstream-review/deviations.md .specify/specs/10059-description-drop-non-content docs/plans/2026-12-11-plan-15-description-non-content.md
git commit -S -m "fix(common): clean description text: drop non-content elements, decode jobindex (Specs 10059, 10060)"
```

Add any plugin spec changed in Task 3 Step 3, and any shared file made for the list, to `git add`. Expected: a signed commit. Then ask the owner whether to push.

### Phase R: 0.13.2 (only on the owner's yes)

- [x] After the push and a green CI run on it, follow `docs/CI.md` "To cut a release" for 0.13.2. Push and tag are each asked for separately.
- [x] Send the release digests to the home-cluster coordinator, and tell Assay the source fix is in 0.13.2 (its own filter stays) and that jobindex descriptions become Markdown as jobs are re-ingested.
- [x] Close: `git mv` this plan to `docs/plans/completed/` and repoint its links.
