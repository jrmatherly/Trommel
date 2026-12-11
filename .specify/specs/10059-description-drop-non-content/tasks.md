# Tasks: 10059 — drop script, style, svg, noscript and template from converted descriptions

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10059 |
| Status       | done |
| Last updated | 2026-12-11 |

- [x] T1 — Red: the cases in spec §6 in `description-converter.spec.ts` and a new `html-utils.spec.ts`; every sample case fails at `8910a8473`.
- [x] T2 — Green, converters: `NON_CONTENT_ELEMENTS` (`string[]`, own file; cast once for turndown), `remove(...)` on both turndown services, the cheerio removal in `plainConverter`. Accept: the converter cases green; the rest of the file unchanged and green.
- [x] T3 — Green, regex helpers: `stripHtmlTags` drops the five elements with their contents, linear in its input. Accept: the `html-utils` cases green, including the timing case; `html-entities.spec.ts`; the 72 plugin suites (plan 15 Task 3); type check; `test:core`; `test:scripts`.
- [x] T4 — Records: log, index rows to done, deviations row; spec done. Accept: `lint:docs`.
