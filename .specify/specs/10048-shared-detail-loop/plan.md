# Plan: 10048 — One detail loop for Dice, Wellfound and Simplify

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10048 |
| Status       | done |
| Last updated | 2026-12-08 |

One commit, `refactor: one detail loop for Dice, Wellfound and Simplify`:

1. The three log-line pin tests, run green on the current code.
2. `runDetailPhase`, `newestFirst` and `statusOf` in `packages/common/src/http/crawl/detail-phase.ts`, exported from the crawl index, with `detail-phase.spec.ts`.
3. Dice, Wellfound and Simplify call it; their copies of the loop, `newestFirst` and `statusOf` go, and imports they no longer use are dropped.
4. The three plugins' suites unedited, the pins, `packages/common`, the type check, `test:core`, `test:scripts`.

Risk: low. The order of calls the tests can observe (the clock, `budgetSignal`, the budget setting's warning, Dice's `DICE_SEND_EXPIRES_AT` warning) is kept by reading `budget` lazily after the cache pass and by Dice reading its switch before the call. The change touches `@ever-jobs/common`, so CI runs the wide plugin suites.
