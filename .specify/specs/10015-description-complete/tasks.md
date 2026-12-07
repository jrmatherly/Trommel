# Tasks: 10015 — Say whether a description is the posting's full text

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10015 |
| Status       | in progress |
| Last updated | 2026-12-07 |

- [x] Task 1 (plan 8 Phase 0 Step 1): The spec folder, index and log rows; the three meanings, the fields derived from the description and Assay's rule
- [ ] Task 2 (Step 2): Tests that `JobPostDto` keeps the flag, omits it when unset, and `normalizeJobPost` keeps `false`; the type check fails on the missing field
- [ ] Task 3 (Step 3): `JobPostDto.descriptionComplete`, the `descriptionDepth` description, the `docs/API_CHANGELOG.md` entry and the deviations row; tests and type check pass
