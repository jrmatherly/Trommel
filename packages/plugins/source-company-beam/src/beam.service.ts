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
 * Bridge to Enter Advanced Mathematics, Inc. (BEAM) —
 * operator of the **dominant US 501(c)(3)-nonprofit math-
 * enrichment program pioneered around the rigorous-math-via-
 * summer-program + year-round-pathway data model** (founded
 * by Daniel Zaharopol in 2011 in New York City; ships BEAM
 * Discovery (rising-7th-grade summer day-camp), BEAM Summer
 * Away (residential summer program for rising 8th graders),
 * BEAM Pathway (year-round 8th-12th-grade pathway through
 * STEM schools and college support), and BEAM Year-Round
 * (Saturday academic enrichment in NYC + LA) across the
 * gifted-and-talented / math-enrichment / STEM-pathway-for-
 * underserved-students segment — alongside competitors
 * AwesomeMath, Math Olympiad Summer Program (MOP), Stanford
 * Math Camp (SUMaC), PROMYS at Boston University, HCSSiM at
 * Hampshire College, and the Ross Mathematics Program — with
 * a hybrid distributed workforce concentrated across New
 * York City (HQ), Los Angeles, and seasonal program sites
 * across the United States) — publishes its consolidated
 * careers board through Greenhouse at the bare slug `beam`
 * — **first-cohort slug-acronym-expansion D-09 asymmetry**
 * vs the wire `company_name === 'Bridge to Enter Advanced
 * Mathematics (BEAM)'` — slug 4 bytes (the acronym only) vs
 * wire 43 bytes (full org name + acronym in parens).
 *
 * **One structural deviation from the Branch (Spec 121)
 * template** — D-09 sub-axis: BEAM's slug-acronym-expansion
 * asymmetry is a NEW first-cohort observation distinct from
 * prior internal-whitespace cases AND distinct from Oscar's
 * slug-extra-word asymmetry. **Second cohort observation of
 * slug-truncation D-09 sub-axis** (after Oscar Spec 133).
 *
 *   1. **D-09 — brand-name trim omitted with FIRST-COHORT
 *      slug-acronym-expansion asymmetric wire form.** Slug
 *      `beam` (4 bytes — the acronym only) vs wire `'Bridge
 *      to Enter Advanced Mathematics (BEAM)'` (43 bytes —
 *      full org name + acronym in parens). **Distinct from
 *      Oscar's slug-extra-word asymmetry** (Spec 133) —
 *      Oscar appended ONE word; BEAM fully expands the
 *      acronym. **Eighty-third cohort plugin to omit D-09**.
 *
 * Shared with Branch:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/beam/jobs/<id>`.
 *     **Fifty-first** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Ninety-second** plugin to apply D-08.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 14 wire
 *     titles in the run-346 probe carry trailing pad bytes;
 *     the plugin emits `listing.title` byte-for-byte without
 *     a `.trim()`. **Twenty-sixth cohort plugin to omit
 *     D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 14
 *     wire department names padded across 4 unique departments
 *     (`'HQ Central Programs'`, `'HQ Fundraising'`, `'Summer
 *     Programs'`, `'Yearround LA'`). **Seventy-fourth cohort
 *     plugin** with fully-clean department pass-through.
 */
const COMPANY_NAME = 'BEAM';
const ID_PREFIX = 'beam-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'beam', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BEAM,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BeamService implements IScraper {
  private readonly logger = new Logger(BeamService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape BEAM');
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
      this.logger.log(`BEAM: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BEAM;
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

    this.logger.log(`BEAM: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
