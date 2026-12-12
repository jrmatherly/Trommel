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
 * Justworks, Inc. — operator of the **dominant SMB-PEO +
 * all-in-one HR platform pioneered around the certified-
 * professional-employer-organization-as-a-service data
 * model** (founded by Isaac Oates in 2012 in New York City;
 * raised ~$143M across rounds at peak ~$2B valuation in
 * February 2022 led by Tiger Global Management; ships
 * Justworks PEO Plus (payroll + benefits + HR + compliance +
 * workers' comp under co-employer model), Justworks Payroll
 * (standalone payroll for non-PEO customers), Justworks Time
 * Tracking, Justworks Hours, and Justworks International
 * Contractor Payments + EOR services across the SMB-PEO /
 * payroll-HR / employer-of-record segment — alongside
 * competitors Gusto, TriNet, Insperity, Rippling, ADP
 * TotalSource, Paychex, Deel, Remote, Velocity Global, and
 * Sequoia One — with a hybrid distributed workforce
 * concentrated across New York City (HQ), Tampa, Aveiro
 * (Portugal), London, and Remote across the United States,
 * Portugal, the United Kingdom, and the European Union) —
 * publishes its consolidated careers board through Greenhouse
 * at the bare slug `justworks` (case-symmetric with the wire
 * `company_name === 'Justworks'`; see Spec 129 § 10 D-05).
 *
 * **Zero structural deviations from the Descript (Spec 112)
 * template** — making this the **thirtieth** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-
 * spin and the **sixth** plugin to use **wire-shape variant
 * 10** (legacy hosted-board apex). All five primary axes share
 * with Descript, with a **first-cohort D-10 sub-axis
 * observation** (double-trailing-space pad form):
 *
 *   - **D-04 — wire-shape variant 10 (legacy hosted-board apex).**
 *     `https://boards.greenhouse.io/justworks/jobs/<id>?gh_jid=<id>`.
 *     **Sixth** plugin in the cohort to use variant 10 (after
 *     Chime, Faire, Flexport, Braze, Descript).
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Eighty-fifth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Justworks'` byte-for-byte (9 bytes —
 *     fully clean, case-symmetric with the lowercase 9-byte
 *     slug `justworks`). **Seventy-sixth cohort plugin to
 *     omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied with FIRST-COHORT
 *     double-trailing-space pad form.** 5 of 82 wire titles
 *     in the run-339 probe carry trailing ASCII-space padding
 *     (~6.1 % pad rate, all trailing-only) — but **one
 *     carries DOUBLE trailing space** (`'Overnight Customer
 *     Support Advocate (Remote)  '` — 2 spaces). **First
 *     cohort observation of multi-byte trailing-pad form** in
 *     D-10. The plugin's `.trim()` operation strips both 1-
 *     space and 2-space pads transparently. **Forty-ninth
 *     cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 82
 *     wire department names padded across 17 unique departments
 *     (`'Corporate & Finance'`, `'Customer Success'`,
 *     `'Customer Success, International Products'`,
 *     `'Engineering'`, `'IT'`, `'Legal & Compliance'`,
 *     `'Marketing'`, `'Operations, Benefits'`, `'Operations,
 *     Payments & Tax'`, `'People'`, `'Product'`, `'Product
 *     Design'`, plus 5 others — clean multi-token forms with
 *     internal whitespace, ampersands, and commas). **Sixty-
 *     eighth cohort plugin** with fully-clean department pass-
 *     through.
 */
const COMPANY_NAME = 'Justworks';
const ID_PREFIX = 'justworks-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'justworks', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.JUSTWORKS,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class JustworksService implements IScraper {
  private readonly logger = new Logger(JustworksService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Justworks');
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
      this.logger.log(`Justworks: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.JUSTWORKS;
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

    this.logger.log(`Justworks: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
