# Plan: 10050 — sources that need a company input are not run without one

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10050 |
| Status       | done |
| Last updated | 2026-12-09 |

One commit, `feat: skip sources that need a company input on category searches`:

1. `packages/plugin`: `requiresInput` on `IPluginMetadata`; `config/required-input.ts` with `hasRequiredInput`, `missingInputDetail`, `CALLER_INPUT_DETAILS` and `isCallerInputRow`; exported from the package index.
2. `apps/api`: the selection check after the credentials check; `bad_input`'s level becomes a function.
3. The two plugins: the manifest field, `bad_input` for a missing input, `empty` with a detail for an input without a page id, no warn.
4. Baseline, `tool_manifest.json`, records.

Risks:
- A caller that names jsonld or notion-pages without the input sees a failed row where it saw `empty`. That is the point: the old row was false.
- The manifest type change reaches every plugin package through `@ever-jobs/plugin`'s types only; no plugin code reads the field, so a type check covers it.
