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
 * Bobbie — operator of the **dominant European-style infant-
 * formula D2C SaaS platform pioneered around the FDA-compliant
 * organic / non-GMO / glyphosate-free clean-label baby-formula
 * data model** (founded by Laura Modi (formerly Airbnb) and
 * Sarah Hardy in 2018 in San Francisco; raised $100M+ across
 * Series A/B/C/D rounds led by Park West, North Sun Ventures,
 * Maveron, and Coatue at peak ~$525M valuation post-Series-D in
 * October 2023; ships a subscription-first organic infant-formula
 * direct-to-consumer brand across the parenting-CPG segment —
 * alongside competitors Kendamil, ByHeart, Serenity Kids, and
 * Earth's Best — with a hybrid distributed workforce concentrated
 * across San Francisco (HQ), Heath, OH (manufacturing plant
 * acquired from Perrigo in 2023), and Remote across the United
 * States) — publishes its consolidated careers board through
 * Greenhouse at the bare slug `bobbie` (the lowercase brand
 * name; case-symmetric with the wire `company_name === 'Bobbie'`
 * — see Spec 093 § 10 D-05).
 *
 * **Zero structural deviations from the Coursera (Spec 068)
 * template** — making this the **ninth** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-
 * spin of a prior cohort plugin with no per-axis deviations
 * (after Coursera off Chime, Flexport off Faire, Glossier off
 * Flexport, Marqeta off Calendly, New Relic off Maven Clinic,
 * Scopely off Marqeta, Typeform-was-actually-one-deviation off
 * Lattice — corrected — and Adyen off Marqeta). All five
 * primary axes share with Coursera:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse
 *     host).** `https://job-boards.greenhouse.io/bobbie/jobs/<id>`.
 *     **Twenty-third** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Forty-ninth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Bobbie'` byte-for-byte (6 bytes — fully
 *     clean; 0 of 9 padded). Case-symmetric with the lowercase
 *     6-byte slug `bobbie`. **Forty-second cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 9 wire
 *     titles in the run-303 probe carry whitespace padding.
 *     **Eighteenth cohort plugin to omit D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 9
 *     wire department names padded (`'Operations'`, `'Brand &
 *     Marketing'`, `'Talent Pipeline'`, `'Commercial'`,
 *     `'Manufacturing'` — clean multi-token forms).
 *     **Thirty-seventh cohort plugin** with fully-clean
 *     department pass-through.
 */
const COMPANY_NAME = 'Bobbie';
const ID_PREFIX = 'bobbie-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'bobbie', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BOBBIE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BobbieService implements IScraper {
  private readonly logger = new Logger(BobbieService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Bobbie');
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
      this.logger.log(`Bobbie: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BOBBIE;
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

    this.logger.log(`Bobbie: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
