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
 * Doximity, Inc. — operator of the **dominant US-physician
 * professional-network + telehealth-tooling platform pioneered
 * around the verified-clinician-credentialing-as-a-service
 * data model** (founded by Jeff Tangney, Shari Buck, and Nate
 * Gross in 2010 in San Francisco; public on the NYSE since
 * June 2021 IPO under ticker `DOCS` at ~$10B initial
 * valuation; ships Doximity Profile (~80 % of US physicians
 * have a profile), Doximity Dialer (HIPAA-compliant secure-
 * call masking), Doximity Mailbox (secure HIPAA messaging),
 * Doximity News (medical-news feed), Doximity Op-Ed
 * (continuing-medical-education content), and Doximity Career
 * Center across the physician-network / telehealth-tooling /
 * pharma-marketing-ops segment — alongside competitors Sermo,
 * Figure 1, and Epocrates — with a hybrid distributed
 * workforce concentrated across San Francisco (HQ) and Remote
 * across the United States) — publishes its consolidated
 * careers board through Greenhouse at the bare slug `doximity`
 * (case-symmetric with the wire `company_name === 'Doximity'`;
 * see Spec 127 § 10 D-05).
 *
 * **Zero structural deviations from the Contentful (Spec 124)
 * template** — making this the **twenty-ninth** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. All five primary axes share with Contentful:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/doximity/jobs/<id>`.
 *     **Forty-sixth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Eighty-third** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Doximity'` byte-for-byte (8 bytes —
 *     fully clean, case-symmetric with the lowercase 8-byte
 *     slug `doximity`). **Seventy-fourth cohort plugin to
 *     omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     2 of 15 wire titles in the run-337 probe carry trailing
 *     ASCII-space padding (~13.3 % pad rate; e.g. `'Data
 *     Analyst '`, `'Product Marketing Manager '`). **Forty-
 *     seventh cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 15
 *     wire department names padded across 7 unique departments
 *     (`'Data'`, `'Engineering'`, `'Finance & Accounting'`,
 *     `'Marketing'`, `'Mobile Engineering'`, `'Sales & Client
 *     Success'`, `'Summer Internships'` — clean multi-token
 *     forms with internal whitespace and ampersands). **Sixty-
 *     sixth cohort plugin** with fully-clean department pass-
 *     through.
 */
const COMPANY_NAME = 'Doximity';
const ID_PREFIX = 'doximity-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'doximity', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.DOXIMITY,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class DoximityService implements IScraper {
  private readonly logger = new Logger(DoximityService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Doximity');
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
      this.logger.log(`Doximity: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.DOXIMITY;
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

    this.logger.log(`Doximity: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
