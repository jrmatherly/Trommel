# Plan: 10059 — drop script, style, svg, noscript and template from converted descriptions

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10059 |
| Status       | done |
| Last updated | 2026-12-11 |

The step-by-step plan is [plan 15](../../../docs/plans/completed/2026-12-11-plan-15-description-non-content.md). It lands in one commit: the red cases, the change to the four helpers (green), and the records.

Packages touched: `packages/common` (two source files, two spec files, one of them new). No dependency changes.

Risk: low to medium. The change removes text inside five elements that hold no posting text, but `stripHtmlTags` is called by 821 plugin files, so it reaches most sources. The plugin suites run in CI; the 72 whose fixtures hold these tags run locally first. A plugin whose expectation held leaked SVG, CSS or script text fails there, and that expectation is updated.
