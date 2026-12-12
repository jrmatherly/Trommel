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
 * Bandwidth, Inc. — operator of the **dominant US-domestic
 * software-defined CPaaS platform pioneered around the
 * carrier-grade voice + messaging API + 911-emergency-services
 * data model** (founded by Henry Kaestner, David Morken, and
 * Mark McCullough in 1999 in Raleigh, NC; Nasdaq-listed (BAND)
 * since November 2017 IPO at a $475M initial valuation; ships
 * voice, messaging, emergency services, and the Maestro CPaaS
 * stack across the cloud-communications segment — alongside
 * competitors Twilio, Vonage, Plivo, Sinch, Telnyx, and
 * MessageBird — with a hybrid distributed workforce
 * concentrated across Raleigh NC (HQ), Denver, Bangalore, and
 * Remote across the United States) — publishes its consolidated
 * careers board through Greenhouse at the bare slug `bandwidth`
 * (the lowercase brand-name; case-symmetric with the wire
 * `company_name === 'Bandwidth'` — see Spec 109 § 10 D-05).
 *
 * **Zero structural deviations from the Airtable (Spec 106)
 * template** — making this the **fifteenth** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-
 * spin (after Coursera off Chime, Flexport off Faire, Glossier
 * off Flexport, Marqeta off Calendly, New Relic off Maven
 * Clinic, Scopely off Marqeta, Adyen off Marqeta, Bobbie off
 * Coursera, Cerebral off Adyen, Misfits Market off New Relic,
 * Monzo off Adyen, PlanetScale off Coursera, Airtable off
 * Cerebral, plus a corrected count). All five primary axes
 * share with Airtable:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse
 *     host).** `https://job-boards.greenhouse.io/bandwidth/jobs/<id>`.
 *     **Thirty-fourth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Sixty-fifth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Bandwidth'` byte-for-byte (9 bytes —
 *     fully clean; 0 of 45 padded). Case-symmetric with the
 *     lowercase 9-byte slug `bandwidth`. **Fifty-sixth cohort
 *     plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     10 of 45 wire titles in the run-319 probe carry trailing
 *     ASCII-space padding (~22 % pad rate — high-mid range).
 *     **Thirty-third cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 45
 *     wire department names padded across 14 unique departments
 *     (`'IT'`, `'Internship'`, `'Marketing'`, `'Network
 *     Engineering'`, `'Network Operations Center'`, `'Network
 *     Strategy'`, `'Ohana Child Development Center'`,
 *     `'Operations'`, plus 6 others — clean multi-token forms).
 *     **Forty-ninth cohort plugin** with fully-clean department
 *     pass-through.
 */
const COMPANY_NAME = 'Bandwidth';
const ID_PREFIX = 'bandwidth-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'bandwidth', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BANDWIDTH,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BandwidthService implements IScraper {
  private readonly logger = new Logger(BandwidthService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Bandwidth');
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
      this.logger.log(`Bandwidth: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BANDWIDTH;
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

    this.logger.log(`Bandwidth: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
