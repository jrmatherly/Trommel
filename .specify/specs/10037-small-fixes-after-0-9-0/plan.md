# Plan: 10037 — small fixes after 0.9.0

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10037 |
| Status       | in progress |
| Last updated | 2026-12-08 |

Two commits, as findings §7 Part B groups them:

1. `fix(scripts): wiring tail and registration check are exact` — items 1 and 2. Scripts and their tests only; `npm run test:scripts`.
2. `fix: markets log, bayt tag, Dice warns once, Jooble needs a keyword; doc corrections` — items 3, 6, 7 and 9 with their tests, and the doc items 3, 4, 5 and 8. The `packages/plugin` suites, the dice, bayt and jooble suites, `test:core`, the type check and `lint:docs`.

Risk: item 3 changes a startup log line that an operator may grep. The guide names it.
