# Spec 10010 — The merge gate keeps one board's differently qualified titles apart

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10010 |
| Status       | in progress |
| Area         | Dedup engine (`dedup-hybrid` merge gate) |
| Last updated | 2026-12-05 |

Q-151 was decided on 2026-12-05: option C, this spec (A2, a same-source qualifier veto) now, and bracketed qualifiers in the title key (B) later as its own spec. Figures are labelled **read** (from code or a primary source, with the place), **measured** or **inferred**.

## 1. Problem

The default dedup engine merges two different postings from one board when their titles differ only inside brackets (read, reproduced in `packages/plugins/dedup-hybrid/__tests__/dedup-same-source.spec.ts`):

- `normalizeTitle` drops every `(…)` and `[…]` span (`packages/common/src/normalize.ts` `TITLE_NOISE`), so "Software Engineer (Payments)" and "Software Engineer (Platform)" both normalise to `swe` and share one canonical key.
- The hash strategy merges on that key, and the merge gate (Spec 1724, `merge-gate.ts` `profilesCompatible`) checks only locations, employment classes and, for one source, the employment label.

With `dedup=true`, the default for REST, GraphQL and the MCP server, the API returns one representative per cluster (`jobs.aggregator.ts` `aggregateRawUnkeyed`), so the second posting is dropped. Measured on the plugin fixtures (Q-151): 17 such groups on one board, all different roles: Perplexity "Member of Technical Staff (Software Engineer, Monetization)" and "(…, Cloud Infrastructure)", Supabase "Support Engineer (AMER)" and "(APAC)", Exiger "(Arabic Speaking)" and "(Chinese Speaking)", renaissancelearning "Account Manager II" and "Account Manager II (Strategic)". Five of the 17 carry a qualifier on one side only.

Assay asks for `dedup=false` and keeps one source's two ids apart (read: assay `packages/triggers/src/ingest/index.ts:47-48`, `ingestor.ts:24-25`), so this spec changes nothing Assay sees.

## 2. Goal

Two postings from the same source whose titles are equal after `normalizeTitle` but carry different bracketed qualifiers are never merged, so the API returns both, also when another board carries a copy of either. Everything Spec 1724 merges today, other than that, still merges.

## 3. Scope

1. `MergeProfile.qualifiers`: the posting's title qualifiers, normalised.
2. A rule in `profilesCompatible`: same source and different qualifiers refuse.
3. `profileKey` and `clusterDiscriminator` read the qualifiers, so groups keep both profiles and split clusters keep stable ids.
4. Tests, docs, the deviations row.

## 4. Non-goals

- **No change to `normalizeTitle`, the canonical key or `dedupKey`.** That is Q-151 option B, a later spec; it moves a key Assay stores.
- **No veto on posting ids.** Two openings of one role with one title still merge (34 groups measured; schema.org `totalJobOpenings`, Workday's openings per requisition: one role), and so do Greenhouse's several posts of one job under one title.
- **A qualifier one board adds or drops does not split postings of different sources.** Boards rewrite titles ("(Remote)" added, a team dropped), so across sources a qualifier on one side only is not a difference (D-03 compares only one source's labels verbatim). Two different qualifiers across sources are (§5.2): without that, the gate's first-fit placement let another board's copy of one sibling absorb the other, and the API dropped a role and showed the other twice (second review, 2026-12-05).
- **No change to the strategies** (hash, MinHash) or their thresholds.

## 5. Contracts

### 5.1 The qualifiers

`titleQualifiersOf(title)` in `merge-gate.ts` returns a string:

- Each `(…)` and `[…]` span of the title after NFKC, found the way `normalizeTitle` finds them (it folds full-width `（）` and `［］` first, with NFKD, which folds them the same way; from an opening bracket to the first closing one, linear time, so a 20 k-character title of unclosed brackets stays fast).
- Each span normalised like `normalizeEmploymentLabel` (NFKC, lower case, every run of characters other than letters and digits to one space, trimmed).
- A span is dropped when it is empty or when every word in it is a noise word: gender markers (`m`, `w`, `f`, `d`, `x`, `h`, `v` as in Dutch "(m/v/x)", `k` as in Polish "(k/m)", `i`, `n`, `mwd`, `div`, `divers`, `diverse`, `all`, `gender`, `genders`, `gn`) and work mode (`remote`, `hybrid`, `onsite`, `on`, `site`, `in`, `office`, `wfh`, `work`, `from`, `home`, `homeoffice`, `telecommute`, `fully`, `flexible`, `ok`, `first`, `only`, `friendly`). Digits are not noise: "Intern (2026)" and "(2027)" are two programs, so "(100% Remote)" stays a qualifier (a duplicate shown is the safer error). These are what one job's several posts on one board vary by (Greenhouse lets one job carry posts in several languages and locations; work mode is judged by the location rule).
- The kept spans, de-duplicated and sorted, joined with `;`. `''` when none is kept.

Examples: "Software Engineer (Payments)" → `payments`; "Ingenieur (m/w/d)" → `''`; "Customer Experience Associate (Bilingual; Spanish) (Remote)" → `bilingual spanish`; "Account Manager II" → `''`; "Pharmacy Technician (Full Time)" → `full time`.

### 5.2 The rule

`MergeProfile` gains `readonly titleKey: string` (`normalizeTitle` of the title) and `readonly qualifiers: string`. `profilesCompatible` adds, after the label rule:

```ts
if (a.titleKey === b.titleKey && a.qualifiers !== b.qualifiers) {
  if (a.source && a.source === b.source) return false; // one source: one side's qualifier alone counts
  if (a.qualifiers && b.qualifiers) return false;      // any sources: two different qualifiers
}
```

An empty set on one side is a difference: within one source the same posting keeps its exact title, so "Account Manager II" and "Account Manager II (Strategic)" are two postings. A posting seen twice (same title) still merges. The rule compares only titles that are otherwise equal: two postings of one source with different titles that a strategy proposes (MinHash on one description, such as one job posted as "Account Executive (EMEA)" and "Account Executive, Europe", which Greenhouse allows) are judged by Spec 1724's rules as before.

### 5.3 Groups and ids

- `profileKey` includes `qualifiers`, so a group holding two qualifier sets keeps both profiles and the pairwise check (Spec 1724 FR-4) sees them.
- `profileKey` also includes `titleKey`, so a group keeps two profiles that differ only in it.
- `clusterDiscriminator` takes the cluster's member profiles (head first) and returns today's value when no member has qualifiers, else that value followed by `|q:` and the union of the members' qualifiers. Two clusters the new rule keeps apart, whose heads share a canonical key, then get ids from their own members, not an ordinal, so the input order does not decide which is which, even when a posting from another source heads one of them. As Spec 1724 FR-5 has it, the discriminated id applies only while both are in the batch; a posting alone keeps its plain id. A cluster with no qualifiers keeps exactly today's discriminator.
- `dedupKey` on `dedup=true` follows: `finalizeRepresentatives` gives two representatives that would share a key their cluster ids (Spec 1724 FR-7). On `dedup=false` nothing changes.

## 6. Test plan

| ID | What | Where |
| --- | --- | --- |
| T1 | `titleQualifiersOf`: the examples of §5.1; nested and unclosed brackets; square brackets; noise-only spans dropped; mixed spans kept whole; order and duplicates do not matter; a 20 000-character title of `(` returns in well under a second | `packages/plugins/dedup-hybrid/__tests__/dedup-merge-gate.spec.ts` |
| T2 | `profilesCompatible`: same source, different qualifiers refuse; one side empty refuses; same qualifiers merge; different sources with different qualifiers merge (the rule is same-source only); gender-marker and work-mode variants of one title from one source merge | same |
| T3 | The engine: the two `it.failing` cases of the reproduction become plain tests and pass for the bracketed case; identical titles with different ids still merge (two openings), and that `it.failing` case is rewritten to assert the merge, as Q-151 decided | `dedup-same-source.spec.ts` |
| T4 | Ids: two clusters split by the rule have distinct ids, and each posting gets the same id in either input order (no ordinal); a posting alone in a batch keeps its plain id, as Spec 1724 FR-5 has it | `dedup-same-source.spec.ts` |
| T5 | The aggregator on `dedup=true` returns both postings with distinct `dedupKey`s; on `dedup=false` they keep their shared per-job key | `apps/api/src/jobs/__tests__/jobs.aggregator.merge-gate.spec.ts` |
| T6 | Regression: the Jane Street list-mode capture still yields 30; every existing `dedup-hybrid` suite and the perf gates pass | existing suites |
| T7 | Baseline: `test:core`, `test:scripts`, the type check, `lint:docs` | local, then CI |

The tests of the new behaviour (the helper, the rule, the split pairs, order-independent ids including a cluster headed by another source, full-width brackets, the aggregator's two keys) fail before the change and pass after. The rest are regression guards that pass before and after: a dash-separated team, one posting seen twice, two openings with one title, a gender-marker variant, a posting alone keeping its plain id, two titles of one job judged by MinHash as before.

## 7. Risks

- **A wrong split on one board.** A board whose two posts of one job differ in a bracketed word outside the noise list (a language name, a city) now shows both. Showing a duplicate is the safer error than dropping a posting; the noise list is the lever.
- **Ids of clusters the rule splits.** A cluster that the rule newly splits changes its id once (it was one cluster). Clusters with no qualifiers keep their ids (T4).
- **Cost.** Profiles are built only for postings a strategy proposes to merge (Spec 1724 NFR-1); the extractor is linear. The perf gates cover it (T6).
