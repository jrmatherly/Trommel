# Spec 10039 — nodesk reads its RSS feed

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10039 |
| Status       | done |
| Area         | `packages/plugins/source-nodesk` |
| Last updated | 2026-12-08 |

Plan 11 Phase 3, decision B1 ([plan](../../../docs/plans/completed/2026-12-08-plan-11-after-0-9-0.md); evidence in [findings](../../../docs/plans/completed/2026-12-08-plan-11-findings.md) §1). Line references are **read** at `844623083`.

## 1. Problem

`source-nodesk` reads `https://nodesk.co/api/jobs/` (`nodesk.constants.ts:1`), which answers 404, so the board returns nothing on every search. It also sends a browser User-Agent (`nodesk.constants.ts:3-4`).

## 2. Evidence

On 2026-12-08 at 20:20 UTC, with the Trommel User-Agent and robots.txt read first (`User-agent: *`, `Allow: /`, `Content-Signal: search=yes,ai-train=no,use=reference`): `GET https://nodesk.co/remote-jobs/index.xml` answered 200, `application/xml`, an RSS 2.0 channel of 10 items. Each item has only:
- `title`: "Role at Company", HTML-escaped twice ("Facebook Ads &amp;amp; Google Ads");
- `link`, with `guid` equal to it, `https://nodesk.co/remote-jobs/<slug>/`;
- `pubDate` (RFC 822 with an offset);
- `description`: plain text, the posting's opening paragraphs.

There is no location, salary or tag. Three items are kept, trimmed, as `__tests__/fixtures/remote-jobs.2026-12-08.xml`. The feed holds only the newest 10 jobs, which B1 accepts. NoDesk's terms allow access "through the interfaces provided"; the listing page advertises this feed, so B1 treats it as one.

## 3. Decisions

- Read the feed with the shared `HttpClient`, no plugin headers (so the configured honest User-Agent goes out), `Accept: application/rss+xml, application/xml`.
- Parse items with a small regex reader, as the other RSS plugins do (no XML dependency).
- Title: decode entities with `decodeHtmlEntities` (it decodes twice), then split on the **last** " at ": the role is before it, the company after. A title with no " at " keeps the whole title and no company.
- `id`: `nodesk-<slug>`, the last path segment of `link`. `jobUrl`: `link`. `datePosted`: `pubDate` as a UTC date (`YYYY-MM-DD`). `description`: the decoded plain text for every `descriptionFormat` (the feed has no markup). `isRemote: true` (a remote-only board), no location.
- `searchTerm` filters on title and description, case-insensitive; `resultsWanted` caps the list.
- A non-feed body (no `<rss`) is an `unknown` failure, as an unparseable answer is elsewhere.
- `nodesk.types.ts` describes a feed item; the old API types go.

Non-goals: paging (the feed has none), the US-only feed (404).

## 4. Test plan

From the fixture, shown failing first against the current plugin (which reads JSON):
- three jobs, with role, company, link, id, date and description;
- the double-escaped "&amp;amp;" reads "&";
- " | " inside the role survives; "Offensive Security Engineer - AMER at ClickHouse" gives company ClickHouse;
- a title with " at " twice splits on the last (a synthetic item);
- `searchTerm` filters; `resultsWanted` caps;
- the request carries no plugin User-Agent header;
- a non-feed body is a failure with a diagnostic, not an empty success.

Then the package's suite, `test:core` and the type check.

## 5. Records

`docs/API_CHANGELOG.md` `[Unreleased]` and `docs/UPGRADE_GUIDE.md` 0.10.0 (nodesk returns jobs again); a deviations row (an upstream plugin rewritten to a feed); `docs/index.md`, `docs/log.md`.
