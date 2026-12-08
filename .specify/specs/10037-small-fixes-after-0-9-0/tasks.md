# Tasks: 10037 — small fixes after 0.9.0

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10037 |
| Status       | in progress |
| Last updated | 2026-12-08 |

- [x] T1 — Item 1: `wireTail` tests for the key. Red test first. Accept: a hand-tagged board is left unchanged; `test:scripts` passes.
- [x] T2 — Item 2: the registration check asserts no unresolved plugins. Accept: the assertion names offenders; a fake unresolved id fails it once by hand.
- [ ] T3 — Item 3: the `Markets:` line counts per-request boards; `UPGRADE_GUIDE.md` corrected. Accept: discovery test red then green.
- [ ] T4 — Item 6: bayt's tag gains the international countries; Spec 10033 row corrected. Accept: `source-markets.spec.ts` red then green.
- [ ] T5 — Item 7: Dice's two settings warn once per bad value. Accept: dice suite red then green.
- [ ] T6 — Item 9: Jooble declares `requiresSearchTerm: true`. Accept: the audit test red then green; deviations row.
- [ ] T7 — Items 4, 5 and 8: the deviations row, the skill's count, the README fields. Accept: `lint:docs` passes.
- [ ] T8 — Records: `UPGRADE_GUIDE.md` and `API_CHANGELOG.md` unreleased entries, `docs/index.md`, `docs/log.md`, spec done. Accept: type check, `test:core`, `test:scripts` and the named suites pass.
