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
 * Misfits Market, Inc. — operator of the **dominant North-
 * American imperfect-produce-and-grocery direct-to-consumer
 * subscription platform pioneered around the surplus / cosmetic-
 * mismatch / discount-grocery data model** (founded by Abhi
 * Ramesh in 2018 in Philadelphia; raised ~$526M across rounds
 * at peak ~$2B valuation in September 2021 led by SoftBank
 * Vision Fund 2; acquired Imperfect Foods in 2022 for ~$200M to
 * consolidate the cohort and expand the cold-chain footprint;
 * ships discounted produce, pantry, dairy, meat, and prepared-
 * meal subscriptions across the US grocery-D2C segment —
 * alongside competitors Hungryroot, Thrive Market, FreshDirect,
 * and Imperfect Foods (now wholly-owned subsidiary) — with a
 * distributed cold-chain workforce concentrated across
 * Philadelphia, Delanco NJ, Northlake IL, Pittston PA, and
 * Phoenix AZ) — publishes its consolidated careers board through
 * Greenhouse at the bare slug `misfitsmarket` (the lowercase
 * concatenated brand-name; case-AND length-asymmetric with the
 * wire `company_name === 'Misfits Market'` two-word brand with
 * internal ASCII space — see Spec 098 § 10 D-05).
 *
 * **Zero structural deviations from the New Relic (Spec 085)
 * template** — making this the **eleventh** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-
 * spin (after Coursera, Flexport, Glossier, Marqeta, New Relic,
 * Scopely, Adyen, Bobbie, Cerebral, plus a corrected count). All
 * five primary axes share with New Relic:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse
 *     host).** `https://job-boards.greenhouse.io/misfitsmarket/jobs/<id>`.
 *     **Twenty-sixth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Fifty-fourth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with INTERNAL-WHITESPACE
 *     wire asymmetry.** Wire `company_name === 'Misfits Market'`
 *     byte-for-byte (14 bytes — two-word brand with internal
 *     ASCII space at index 7; case-AND length-asymmetric vs the
 *     lowercase 13-byte concatenated slug `misfitsmarket`).
 *     **Sixth** internal-whitespace asymmetry case in the
 *     cohort (after Scale AI's run-274 first-ever, Maven Clinic,
 *     Stitch Fix, New Relic, and Dollar Shave Club). 0 of 44
 *     padded. **Forty-seventh cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     6 of 44 wire titles in the run-308 probe carry trailing
 *     ASCII-space padding (~13.6 % pad rate — mid-range cohort
 *     position). **Twenty-fourth cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 44
 *     wire department names padded (`'Distribution'`,
 *     `'Marketing'`, `'Merchandising'`, `'Operations'`,
 *     `'Safety'` — clean single-token forms). **Fortieth
 *     cohort plugin** with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Misfits Market';
const ID_PREFIX = 'misfitsmarket-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'misfitsmarket', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.MISFITSMARKET,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class MisfitsMarketService implements IScraper {
  private readonly logger = new Logger(MisfitsMarketService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Misfits Market');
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
      this.logger.log(`Misfits Market: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.MISFITSMARKET;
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

    this.logger.log(`Misfits Market: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
