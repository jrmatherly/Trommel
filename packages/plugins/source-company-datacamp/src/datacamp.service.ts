import { SourcePlugin, PluginRegistry } from '@ever-jobs/plugin';

import { Injectable, Logger, Optional } from '@nestjs/common';
import {
  ACTIONABLE_SCRAPE_REASONS,
  classifyScrapeError,
  IScraper,
  JobPostDto,
  JobResponseDto,
  ScrapeDiagnostics,
  ScraperInputDto,
  Site,
} from '@ever-jobs/models';

/**
 * DataCamp — operator of the dominant data-and-AI-skills online-
 * learning platform pioneered around the in-browser interactive-
 * coding-exercise data model (founded by Jonathan Cornelissen,
 * Dieter De Mesmaeker, and Martijn Theuwissen in 2013 in Leuven,
 * Belgium; raised $30M+ across rounds led by Spectrum Equity,
 * Accomplice, and Arthur Ventures; ships a hybrid B2C
 * interactive-coding-tutorial subscription + B2B DataCamp for
 * Business enterprise-skill-tracking platform across the
 * lifelong-learning segment — alongside competitors Coursera,
 * Udemy, Pluralsight, edX, and Codecademy — with a hybrid
 * distributed workforce concentrated across Belgium, the
 * Netherlands, the United Kingdom, and Remote EU/US) — publishes
 * its consolidated careers board through Greenhouse at the bare
 * lowercase concatenated slug `datacamp` (case-asymmetric with
 * the wire `company_name === 'DataCamp'` which carries the
 * brand's CamelCase form; see Spec 081 § 10 D-05). The wire
 * `company_name` is the literal CamelCase brand string
 * `'DataCamp'` byte-for-byte (8 bytes; same byte-count as the
 * lowercase slug `datacamp` but byte-distinct via case at byte
 * index 4 — `C` vs `c`).
 *
 * **One structural deviation** from the MasterClass (Spec 075)
 * template — D-11 **applied** with leading-space-pad form
 * (DataCamp 1/41 padded with single-leading-space `' IT'`;
 * MasterClass 0/6 padded — fully-clean department pass-
 * through). All other axes share with MasterClass: D-04
 * wire-shape variant 2 (canonical Greenhouse host), D-08
 * entity-decode-then-tag-strip, D-09 omitted with case-only
 * asymmetry, D-10 omitted (both 0/N padded). DataCamp is the
 * **second cohort plugin** with case-only slug/wire asymmetry
 * — proving out the MasterClass shape is a recurring axis.
 * **Distinct deviation axis from Lattice's first D-11
 * application**: DataCamp leading-space vs Lattice trailing-
 * space; both handled by the same `String.prototype.trim()`
 * semantic.
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse
 *      host).** DataCamp's tenant publishes its `absolute_url`
 *      on the canonical Greenhouse variant-2 shape
 *      `https://job-boards.greenhouse.io/datacamp/jobs/<id>` —
 *      the baseline shape used by the majority of cohort
 *      plugins from Klaviyo onwards. **Twenty-first cohort
 *      plugin** to use canonical variant 2 (extending the
 *      baseline streak after Calendly's Spec 080 return-to-
 *      baseline observation following Bitwarden's variant-18
 *      first-cohort observation in Spec 079).
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte;
 *      the **fallback** `jobUrl` constructor (when Greenhouse
 *      omits `absolute_url`) reconstructs the same canonical
 *      variant-2 form `https://job-boards.greenhouse.io/datacamp/jobs/<id>`
 *      (deterministic given the listing ID — no defence-in-
 *      depth divergence between wire and fallback).
 *
 *   2. **D-08 — entity-decode-then-tag-strip description
 *      pipeline.** Like every plugin from Klaviyo onwards,
 *      DataCamp's `content` is HTML-entity-encoded
 *      (`&lt;p&gt;&lt;strong&gt;About DataCamp&lt;/strong&gt;
 *      &lt;/p&gt;`), so the plugin decodes entities BEFORE
 *      stripping tags. **Thirty-seventh** plugin in the cohort
 *      to apply D-08.
 *
 *   3. **D-09 — brand-name trim omitted (case-only
 *      asymmetry).** Wire `company_name === 'DataCamp'` byte-
 *      for-byte (8 bytes; PascalCase). Slug `datacamp` is also
 *      8 bytes — slug/wire EQUAL-byte-length but byte-distinct
 *      via case alone at byte index 4. Same shape as
 *      MasterClass (Spec 075 § 10 D-09 — slug `masterclass` /
 *      wire `'MasterClass'`). The plugin reads
 *      `listing.company_name` directly with `'DataCamp'` as a
 *      defensive fallback. **Thirty-first cohort plugin to omit
 *      D-09**, but the **eighth slug/wire asymmetry case
 *      overall** (after Ramp Network, Scale AI, fuboTV,
 *      Honeycomb, MasterClass, Maven Clinic, and Stitch Fix);
 *      and the **second** equal-length-case-only asymmetry
 *      case after MasterClass.
 *
 *   4. **D-10 — wire-title `.trim()` omitted (no observed
 *      pad).** DataCamp's wire titles are 0 of 41 padded
 *      (~0 % pad rate — fully clean) in the run-291 probe. The
 *      plugin emits `listing.title` byte-for-byte without a
 *      `.trim()` (the pass-through preserves byte-fidelity to
 *      the wire shape; if DataCamp introduces title padding
 *      upstream, the byte-for-byte assertion in the unit-test
 *      happy path catches the diff). **Thirteenth cohort plugin
 *      to omit D-10**.
 *
 *   5. **D-11 — wire-department `.trim()` applied (leading-
 *      pad form — first cohort observation).** DataCamp's wire
 *      department names are 1 of 41 padded with **leading**
 *      ASCII space (`' IT'` — the `' IT'` 3-byte form trims to
 *      the 2-byte `'IT'`; ~2.4 % overall pad rate). The plugin
 *      applies `.trim()` to the wire `departments[0].name`
 *      before downstream filters and emit. **Second cohort
 *      plugin to apply D-11** (after Lattice in Spec 074 with
 *      a trailing-pad form); **first** cohort plugin to apply
 *      D-11 with a **leading-pad** form — opening the leading-
 *      pad sub-axis under D-11.
 */
const COMPANY_NAME = 'DataCamp';
const ID_PREFIX = 'datacamp-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'datacamp', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.DATACAMP,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class DatacampService implements IScraper {
  private readonly logger = new Logger(DatacampService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape DataCamp');
      // A registry miss is a wiring problem, not an empty board -
      // not_registered keeps the two distinguishable upstream.
      return new JobResponseDto(
        [],
        new ScrapeDiagnostics('not_registered', 'Greenhouse source plugin is not registered'),
      );
    }

    const wanted = input.resultsWanted;
    const jobs: JobPostDto[] = [];
    const seen = new Set<string>();
    let actionable: ScrapeDiagnostics | undefined;
    let fallback: ScrapeDiagnostics | undefined;

    for (const board of BOARDS) {
      const remaining = wanted == null ? undefined : wanted - jobs.length;
      if (remaining !== undefined && remaining <= 0) break;
      this.logger.log(`DataCamp: delegating to Greenhouse (${board.companySlug})`);

      let result: JobResponseDto;
      try {
        result = await backend.scrape({
          ...input,
          // Never forward the caller's credentials to a third party's board
          // (Spec 1735 §4.5): an authenticated ATS path would answer with the
          // caller's own jobs under this company's name.
          auth: undefined,
          companySlug: board.companySlug,
          ...(remaining !== undefined ? { resultsWanted: remaining } : {}),
        } as ScraperInputDto);
      } catch (err: unknown) {
        // Adapters resolve rather than throw; classify a regression instead of
        // letting one board sink the fan-out.
        actionable = actionable ?? classifyScrapeError(err);
        continue;
      }

      const diagnostics = result.diagnostics;
      if (diagnostics) {
        if (ACTIONABLE_SCRAPE_REASONS.includes(diagnostics.reason)) {
          actionable = actionable ?? diagnostics;
        } else {
          fallback = fallback ?? diagnostics;
        }
      }

      for (const job of result.jobs ?? []) {
        job.site = Site.DATACAMP;
        job.companyName = COMPANY_NAME;
        if (job.id?.startsWith(board.atsIdPrefix)) {
          job.id = ID_PREFIX + job.id.slice(board.atsIdPrefix.length);
        }
        const key = job.id ?? job.jobUrl ?? job.title;
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        jobs.push(job);
      }
    }

    this.logger.log(`DataCamp: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
