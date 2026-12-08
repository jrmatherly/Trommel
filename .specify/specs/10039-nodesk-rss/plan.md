# Plan: 10039 — nodesk reads its RSS feed

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10039 |
| Status       | done |
| Last updated | 2026-12-08 |

One commit, `fix(source-nodesk): read the RSS feed`: the fixture and failing tests, then the service, constants and types, then the records. Risk: the feed's title format changes; the parser keeps the whole title when there is no " at ".
