# Tasks: 10060 — jobindex: decode the RSS description before converting it

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10060 |
| Status       | done |
| Last updated | 2026-12-11 |

- [x] T1 — Fixture: robots.txt, then one honest-UA GET of the RSS feed; cut to two items. Record the description form (CDATA or escaped).
- [x] T2 — Red: `jobindex.service.spec.ts` Markdown, plain and HTML cases fail at `d970d2c62`; the failure case asserts `fetch_error`.
- [x] T3 — Green: `decodeHtmlEntitiesOnce` before the format branch (the final review found the double pass); baseline line removed. Accept: the spec; `test:scripts`.
