# Plan: 10045 — Plugins' errors during a scrape log at debug

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10045 |
| Status       | done |
| Last updated | 2026-12-08 |

One commit, `feat: plugins' errors during a scrape log at debug`: the failing tests and the before measurement, then `ScrapeAwareLogger` and its use in `main.ts`, the two plugins' diagnostics and the registration guard, then the records.

Risk: a plugin that reports a failure only through its error line, with no diagnostic, goes quiet. Two were found by review and are fixed here; the rest set diagnostics (plan G3). A future such plugin shows as `empty` in the response, as it would to a client today.
