# Spec 10060 — jobindex: decode the RSS description before converting it

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10060 |
| Status       | done |
| Area         | `packages/plugins/source-jobindex/src/jobindex.service.ts`; a new `__tests__/jobindex.service.spec.ts` and fixture |
| Last updated | 2026-12-11 |

Plan 15 ([plan](../../../docs/plans/completed/2026-12-11-plan-15-description-non-content.md)), alongside Spec 10059. Every claim below was read or measured at `d970d2c62` on 2026-12-11, or reported by home-cluster from Assay's production standby the same day.

## 1. Problem

Every jobindex description in Assay is raw HTML instead of Markdown. Home-cluster counted, read-only on Assay's standby at ~04:23 UTC 2026-12-11:

| jobindex rows | Value |
| --- | --- |
| total | 455 |
| with a `p`, `div`, `br`, `li`, `ul`, `strong` or `b` tag as text | 455 |
| with `&lt;`, `&gt;` or `&amp;` | 68 |
| with a `svg`, `style`, `script`, `noscript` or `template` tag as text | 3 (of 71,039 rows on all sites; none on another site) |

Row 5788 starts with jobindex's own result markup as text: `<div class="jobsearch-result"> <div class="PaidJob"> …`, an uppercase `<A HREF="…" target="\_blank">` and an `<img … ALT="YouSee">`. The `\_` is turndown escaping Markdown in a text node, so turndown received the HTML as text, not as elements.

The plugin reads `<description>` with a regex (`jobindex.service.ts:105-122`). For a CDATA section it returns the HTML. For an entity-escaped description (`&lt;div&gt;…`), the usual RSS form, it returns the escaped text, and `mapJob` (`:125-135`) hands that to `markdownConverter` or `htmlToPlainText` unchanged. Turndown decodes the entities into a text node and writes the tags out literally. Plan 15 Task 4 captured one feed response on 2026-12-11 (robots.txt allows `/jobsoegning?format=rss&q=…` for `*`; 200, `application/rss+xml`, 20 items): every `<description>` is entity-escaped with hex entities (`&#x3C;div class=&#x22;jobsearch-result&#x22;&#x3E;`), which confirms the cause.

jobindex has no service spec (it is in the `noServiceSpec` list of `scripts/__tests__/fixtures/plugin-rules-baseline.json`), so no test saw this.

## 2. Scope

- `mapJob`: decode the description once with a new `decodeHtmlEntitiesOnce` (`@ever-jobs/common`, `html-utils.ts`) before the format branch, for every format. A caller asking for `html` then gets HTML rather than escaped text.
- A fixture under `packages/plugins/source-jobindex/__tests__/fixtures/`, cut down from one captured feed response (two items), and `__tests__/jobindex.service.spec.ts`:
  - Markdown: the description has no `<div`, `<a ` or `<img` text, keeps the posting's words, and has no `\_` escapes.
  - Plain text: no tag text.
  - HTML: real tags, not `&lt;`.
  - The second item's salary icon `<svg><title>Løn:</title>…</svg>`: Markdown keeps the salary and drops `Løn:` (Spec 10059 on real data).
  - Escaped text inside the posting stays text: `Use List&lt;T&gt; and R&amp;D`, escaped once more by the feed, gives `Use List<T> and R&D` as plain text.
  - A failed request reports `fetch_error` in `diagnostics` (the plugin rules require a diagnostic assertion).
- Remove `source-jobindex` from `noServiceSpec` in the baseline (`UPDATE_PLUGIN_RULES_BASELINE=1`).
- Records: this spec, its plan and tasks, `docs/index.md` row, the plan 15 log entry, a `deviations.md` row.

## 3. Decisions

### 3.1 Decode in the plugin, exactly once

The feed escapes its HTML with one XML layer, so one decoding pass restores it. `decodeHtmlEntities` (Spec 10034) runs a second pass when the first changed anything, which turns text the posting itself escaped into markup: `&#x26;lt;T&#x26;gt;` would become `<T>` and vanish as a tag (found by the final review, measured). `decodeHtmlEntitiesOnce` is the same pass run once; the HTML converters then read `&lt;T&gt;` as text. Fixing it centrally (in `markdownConverter`) would decode again for the many plugins that already pass HTML; the plugin is the boundary that knows its feed escapes.

### 3.2 One live request, named here

The fixture comes from one GET of the jobindex RSS feed: robots.txt first, the honest default User-Agent (`Mozilla/5.0 (compatible; Trommel/1.0; +…/docs/CRAWLER.md)`, `packages/common/src/http/crawl/defaults.ts`), a search term, nothing else. If robots.txt disallows the path, no request is sent and the fixture is built by hand from the row 5788 shape, with that recorded.

### 3.3 The rest of the plugin stays

The plugin's browser User-Agent header, its result count and its fields are out of scope. Assay's 455 stored rows are not rewritten here; they change when Assay next ingests each job.

## 4. Non-goals

- Other plugins with an RSS regex. None is reported; each gets its own spec on evidence.
- Rewriting rows already in Assay.
- Spec 10059's element removal; it applies to jobindex's descriptions once they are decoded.

## 5. Contracts

No API, GraphQL, MCP tool or `/health` change. jobindex's `description` becomes Markdown or plain text as requested, instead of HTML-as-text. Assay is told with the 0.13.2 release.

## 6. Test plan

| Check | Proves |
| --- | --- |
| `jobindex.service.spec.ts`, red at `d970d2c62` on the three format cases and the salary-icon case | The plugin decodes before converting, and Spec 10059 then removes the icon's title |
| Its failure case | `fetch_error` is reported, not an empty success |
| `npm run test:scripts` after the baseline update | The plugin rules pass with jobindex off `noServiceSpec` |
| Type check and `test:core` | Nothing else moved |

## 7. Release

With Spec 10059 in 0.13.2, on the owner's yes.
