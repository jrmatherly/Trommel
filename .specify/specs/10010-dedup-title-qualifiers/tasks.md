# Tasks: 10010 — The merge gate keeps one board's differently qualified titles apart

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10010 |
| Status       | done |
| Last updated | 2026-12-05 |

- [x] Task 1: Q-151 decided (C) in `docs/questions.md`, the reproduction `dedup-same-source.spec.ts`, the spec folder, index and log rows
- [x] Task 2: `titleQualifiersOf`, `MergeProfile.qualifiers`, the same-source rule in `profilesCompatible`, `profileKey`, `clusterDiscriminator`; tests T1 to T5 first (§5, §6)
- [x] Task 3: Docs (the API changelog line; the deviations row, which records that this revisits Spec 1724's §3 non-goal, since Spec 1724 is upstream's file), a review on a second model, the baseline T6 and T7
- [x] Task 4: Owner steps: push, CI green; spec done. Done 2026-12-05: pushed `c6b3a722`, CI run 47601456884 green. Released in `v0.4.0` (tag on `866e9ceb`, 2026-12-05)
