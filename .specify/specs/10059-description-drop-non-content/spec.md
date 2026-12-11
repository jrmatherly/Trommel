# Spec 10059 — drop script, style, svg, noscript and template from converted descriptions

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10059 |
| Status       | done |
| Area         | `packages/common/src/converters/description-converter.ts`, `packages/common/src/utils/html-utils.ts`; their specs in `packages/common/__tests__/` |
| Last updated | 2026-12-11 |

Plan 15 ([plan](../../../docs/plans/completed/2026-12-11-plan-15-description-non-content.md)). Every claim below was read or measured at `8910a8473` on 2026-12-11.

## 1. Problem

Assay reported on 2026-12-11 (its v0.3.31, `eef7231`) that an inline company logo would show as `<title>…<path …/>` text in a job card. Its finding came from a read-only research pass on 2026-12-10 that reproduced the leak with a synthetic string (`<svg><title>Company logo</title><path d="M12 0"/></svg> ACME hires.`); no production row was recorded, so no source is named (Assay, 2026-12-11). The cause is in Trommel's shared helpers: every path that turns description HTML into text keeps the text inside elements that carry no description content.

Measured with the repository's installed turndown (7.2.5) and cheerio (1.2.0), this input through each path:

```html
<p>Hi</p><svg><title>Logo</title><path d="M0"/></svg><style>.a{}</style><script>x=1</script><noscript>nojs</noscript><template>t</template><p>End</p>
```

| Path | Plugin files that call it (non-test, `grep`) | Output today |
| --- | --- | --- |
| `stripHtmlTags` (`html-utils.ts:23`, the regex `/<[^>]*>/g`) | 821 | `HiLogo.a{}x=1nojstEnd` |
| `htmlToPlainText` (`html-utils.ts`, calls `stripHtmlTags`) | 260 | `Hi\nLogo.a{}x=1nojstEnd` |
| `markdownConverter` (turndown; the edge-safe service and the stock one behind `edgeSafe: false`) | 277 | `Hi\n\nLogo.a{}x=1\n\nnojs\n\nEnd` |
| `plainConverter` (cheerio `$.text()`) | 8 | `HiLogo.a{}x=1nojstEnd` |

The SVG `<title>`, CSS, JavaScript, `<noscript>` fallback and `<template>` text reach the description. Turndown alone already drops `<template>` content, because the parser puts it in a separate document fragment.

The regex helpers are the larger path. About 780 plugin call sites have the form `description: listing.content ? stripHtmlTags(decodeHtmlEntities(listing.content)) : null` with no `descriptionFormat` branch (for example `packages/plugins/source-company-orchard/src/orchard.service.ts:106-108`), so a request for Markdown never reaches turndown for those sources.

Assay asks for `descriptionFormat: "markdown"` (`assay/packages/triggers/src/ingest/config.ts:259`). Assay now strips these elements itself (v0.3.31) and keeps that filter, so this change cleans the text at the source; Assay does not depend on it.

## 2. Scope

- One exported list, `NON_CONTENT_ELEMENTS = ['script', 'style', 'svg', 'noscript', 'template'],` typed `string[]` in `packages/common/src/utils/non-content-elements.ts`; the converter casts it once to `TurndownService.TagName[]`, because under `tsconfig.typecheck.json` turndown's `TagName` is `keyof HTMLElementTagNameMap` and the DOM types list `svg` under SVG tag names (TS2345 without the cast; turndown matches by node name at runtime).
- `description-converter.ts`:
  - `markdownConverter`: `remove(NON_CONTENT_ELEMENTS)` on both turndown services, so `edgeSafe: false` gets the same cleanup.
  - `plainConverter`: remove the same elements with cheerio before `$.text()`.
- `html-utils.ts`: `stripHtmlTags` removes each of these elements with its contents before stripping the remaining tags. `htmlToPlainText` gets the change through its call. The removal:
  - is case-insensitive (`<SCRIPT>`), lower-casing ASCII only, because a full `toLowerCase()` turns `İ` into two code units and would shift every index after it (found by the final review: three `İ` cost three characters of posting text);
  - matches a name only when whitespace, `/` or `>` follows it, so a custom element such as `<svg-icon>` is an ordinary tag;
  - leaves a self-closing `<svg … />` as a plain tag, so it cannot swallow text up to a later `</svg>`;
  - keeps today's behaviour for an opener with no closer, or a closer with no `>` (the tag goes, the text after it stays);
  - ends an element at its first closer, so a same-name nested element (`<svg><svg></svg>x</svg>`) keeps its tail (accepted; a `shortcut:` comment marks it);
  - runs in time linear in the input: no backtracking regex over the whole text, and a missing closer is not searched for again for each later opener of the same element (the file already guards against quadratic regexes, `description-converter.ts:52-56`).
- Specs: the cases in §6.
- Records: this spec, its plan and tasks, `docs/index.md` rows, a `docs/log.md` entry, and a `docs/upstream-review/deviations.md` row (fork-only behaviour of shared helpers).

Measured on a scratch copy at `8910a8473`: with `remove([...])` the sample gives `Hi\n\nEnd` from both turndown services, the cheerio removal gives `HiEnd`, and surrounding text and emphasis are kept (`<p>Apply <svg><title>x</title></svg>now <b>here</b></p>` → `Apply now **here**`; today `Apply xnow **here**`).

## 3. Decisions

### 3.1 The five elements

`script`, `style`, `svg`, `noscript` and `template`, as Assay named them. Each holds code, markup or a fallback, never the posting's text. `template` is listed even though turndown already drops it, because the regex helpers and cheerio's `$.text()` read it. One plugin already strips a superset in its own parser (`packages/plugins/source-ats-softy/src/softy.parser.ts:217,321`), which shows the list is safe for real descriptions.

### 3.2 `noscript` goes with its contents

A `<noscript>` block is a fallback for browsers without JavaScript. In a job description it is a tracking pixel or a "please enable JavaScript" line. Dropping it can lose real text only if a board put its posting inside `<noscript>`, which no plugin is known to do (inferred; not measured across the ~1,950 plugins).

### 3.3 Known effects (accepted)

Measured or read on 2026-12-11:
- `<noscript><img alt="pix" src="x"></noscript>` no longer gives `![pix](x)` in Markdown.
- A link that holds only an icon and a word keeps the word: `<a href="/x"><svg>…</svg> Apply</a>` → `[ Apply](/x)`.
- Text inside `<svg><text>` goes with the SVG.
- Entity-escaped markup (`&lt;svg&gt;`) is text, not an element, so turndown keeps it literally. The regex path decodes entities first in its usual call (`stripHtmlTags(decodeHtmlEntities(…))`), so there it is removed.

### 3.4 All four helpers, one list

Fixing only the turndown and cheerio converters would reach 285 plugin files and leave the 821 on `stripHtmlTags`. The helpers live in `packages/common`, so one change reaches every source that uses any of them. No plugin imports turndown itself (`grep` under `packages/plugins/`, 2026-12-11). A plugin that builds description text by other means is unchanged.

### 3.5 `descriptionFormat: "html"` is unchanged

A caller that asks for HTML receives the board's HTML as the plugin produced it. Sanitising HTML is a separate concern and not part of this spec.

## 4. Non-goals

- Sanitising the `html` format (§3.5).
- Removing other non-content elements (`iframe`, `object`, `form`, `head`, comments). None was reported; add them only on evidence.
- `removeAttributes` and the other helpers in these files.
- Any change to the Spec 1698 emphasis and heading rules or `tidyMarkdown`.
- Plugins that return raw HTML where a caller asked for Markdown or plain text. Such a plugin gets its own fix when one is found.
- Re-converting descriptions already stored by Assay.

## 5. Contracts

No API, GraphQL, MCP tool or `/health` shape change. The jobs-api contract with Assay is untouched. The text of `description` (and any other field a plugin passes through these helpers) changes for HTML that contains one of the five elements: that text no longer contains their contents. Assay was told on 2026-12-11 that this would come at the source and keeps its own filter.

## 6. Test plan

| Check | Proves |
| --- | --- |
| `description-converter.spec.ts`, a new `describe`: the §1 sample through `markdownConverter` (default) gives `Hi\n\nEnd`; red at `8910a8473` | The edge-safe service drops the five elements |
| The same sample with `edgeSafe: false` gives `Hi\n\nEnd`; red | The stock service gets the same cleanup |
| The same sample through `plainConverter` gives `HiEnd`; red | The cheerio converter drops them |
| `markdownConverter('<p>Apply <svg><title>x</title></svg>now <b>here</b></p>')` gives `Apply now **here**`; red (today `Apply xnow **here**`) | Removal keeps neighbouring text and the Spec 1698 rules |
| A new `html-utils.spec.ts`: the sample through `stripHtmlTags` gives `HiEnd` and through `htmlToPlainText` gives `Hi\nEnd`; red | The regex path drops the five elements |
| `stripHtmlTags`: `<SCRIPT>x</SCRIPT>a` → `a`; `<svg/>keep<svg><title>t</title></svg>` → `keep`; `<svg-icon>Apply</svg-icon> now<svg>x</svg>` → `Apply now`; `<script>no closer` → `no closer`; `<b>a</b>` → `a` | Case, self-closing, missing closer, and unchanged ordinary tags |
| `stripHtmlTags` on 100,000 copies of `<script>` with no closer finishes in under 1 s | No quadratic rescans |
| The existing cases in `description-converter.spec.ts` and `html-entities.spec.ts` pass unchanged | No regression |
| The suites of the 72 plugins whose `__tests__` hold `<svg`, `<style`, `<script`, `<noscript` or `<template` (any case; measured 2026-12-11) | The plugins most likely to see a changed description; an expectation that held leaked text is updated |
| Type check, `test:core`, `test:scripts`, `lint:docs` | Nothing else moved; the other plugin suites are left to CI |

No live request is needed: all inputs are synthetic. Spec 10060's jobindex fixture adds one real case (a salary icon `<svg><title>Løn:</title>…</svg>`).

## 7. Release

A patch release, 0.13.2, cut by the steps in `docs/CI.md` only on the owner's yes, with push and tag each asked for separately.
