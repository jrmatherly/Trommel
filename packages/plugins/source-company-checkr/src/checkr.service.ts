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
 * Checkr, Inc. — operator of the **dominant API-driven
 * background-screening + identity-verification platform
 * pioneered around the people-trust-as-a-service data model**
 * (founded by Daniel Yanisse and Jonathan Perichon in 2014 in
 * San Francisco; raised ~$679M across rounds at peak ~$5B
 * valuation in September 2021 led by Tiger Global Management
 * and T. Rowe Price; ships Checkr Background Checks (criminal
 * / MVR / drug / employment / education verifications),
 * CheckrPay, Continuous Crime Monitoring, Adverse Action
 * workflows, Truework income / employment verification
 * (acquired November 2024 for ~$200M), and CheckrX (FCRA-
 * compliant tenant-facing screening) across the background-
 * screening / identity-verification / HR-tech segment —
 * alongside competitors Sterling, HireRight, Accurate
 * Background, GoodHire, and First Advantage — with a hybrid
 * distributed workforce concentrated across San Francisco
 * (HQ) and Remote across the United States) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `checkr` (case-symmetric with the wire `company_name
 * === 'Checkr'`; see Spec 123 § 10 D-05).
 *
 * **Zero structural deviations from the Otter (Spec 116)
 * template** — making this the **twenty-sixth** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. All five primary axes share with Otter:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/checkr/jobs/<id>`.
 *     **Forty-second** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Seventy-ninth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Checkr'` byte-for-byte (6 bytes —
 *     fully clean, case-symmetric with the lowercase 6-byte
 *     slug `checkr`). **Seventieth cohort plugin to omit D-09
 *     — the cohort crosses the 70-plugin D-09-omission
 *     threshold at this run**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     2 of 65 wire titles in the run-333 probe carry trailing
 *     ASCII-space padding (~3.1 % pad rate; e.g.
 *     `'Implementation Manager, Customer Success '`, `'Senior
 *     Python Engineer, Truework '`). **Forty-fifth cohort
 *     plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 65
 *     wire department names padded across 13 unique departments
 *     (`'CheckrX'`, `'Customer Success'`, `'Engineering'`,
 *     `'Finance'`, `'Implementations'`, `'Information
 *     Technology'`, `'Legal & Compliance'`, `'Marketing'`,
 *     `'Operations'`, `'People'`, `'Product'`, `'Revenue
 *     Operations'`, `'Sales'` — clean multi-token forms with
 *     internal whitespace and ampersands; `'CheckrX'` carries
 *     the embedded brand-name dept naming convention as an
 *     observability sub-axis). **Sixty-third cohort plugin**
 *     with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Checkr';
const ID_PREFIX = 'checkr-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'checkr', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CHECKR,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class CheckrService implements IScraper {
  private readonly logger = new Logger(CheckrService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Checkr');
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
      this.logger.log(`Checkr: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CHECKR;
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

    this.logger.log(`Checkr: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
