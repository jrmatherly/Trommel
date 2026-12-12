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
 * Braze, Inc. — operator of the **dominant customer-engagement
 * SaaS platform pioneered around the cross-channel messaging +
 * journey-orchestration data model** (founded by Bill Magnuson,
 * Jon Hyman, and Mark Ghermezian in 2011 as Appboy in New York
 * City; rebranded to Braze in 2017; Nasdaq-listed (BRZE) since
 * November 2021 IPO at a $7.8B initial valuation; ships push,
 * email, SMS, in-app, content cards, and the Sage AI
 * intelligence layer across the customer-engagement / customer-
 * data-platform segment — alongside competitors Iterable,
 * MoEngage, OneSignal, Twilio Engage, Klaviyo, Salesforce
 * Marketing Cloud, and Adobe Marketo — with a hybrid distributed
 * workforce concentrated across New York (HQ), Chicago,
 * Austin, San Francisco, London, Berlin, Singapore, Tokyo,
 * Sydney, and Remote across the United States, UK, EU, and
 * APAC) — publishes its consolidated careers board through
 * Greenhouse at the bare slug `braze` (the lowercase brand-
 * name; case-symmetric with the wire `company_name === 'Braze'`
 * — see Spec 110 § 10 D-05).
 *
 * **Zero structural deviations from the Flexport (Spec 070)
 * template** — making this the **seventeenth** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-
 * spin (after Coursera, Flexport, Glossier, Marqeta, New Relic,
 * Scopely, Adyen, Bobbie, Cerebral, Misfits Market, Monzo,
 * PlanetScale, Airtable, Bandwidth, plus corrected counts).
 * All five primary axes share with Flexport:
 *
 *   - **D-04 — wire-shape variant 10 (legacy hosted-board apex).**
 *     `https://boards.greenhouse.io/braze/jobs/<id>?gh_jid=<id>`.
 *     **Fourth** plugin in the cohort to use variant 10 (after
 *     Chime, Faire, Flexport).
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Sixty-sixth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Braze'` byte-for-byte (5 bytes — fully
 *     clean; 0 of 207 padded). Case-symmetric with the
 *     lowercase 5-byte slug `braze`. **Fifty-seventh cohort
 *     plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     3 of 207 wire titles in the run-320 probe carry trailing
 *     ASCII-space padding (~1.5 % pad rate — low-end of cohort).
 *     **Thirty-fourth cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 207
 *     wire department names padded across 11 unique departments
 *     (`'Customer Experience'`, `'Engineering'`, `'Finance'`,
 *     `'GTM Operations'`, `'Growth'`, `'Legal'`, `'Marketing'`,
 *     `'Partnerships'`, plus 3 others — clean multi-token
 *     forms). **Fifty-first cohort plugin** with fully-clean
 *     department pass-through.
 */
const COMPANY_NAME = 'Braze';
const ID_PREFIX = 'braze-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'braze', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BRAZE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BrazeService implements IScraper {
  private readonly logger = new Logger(BrazeService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Braze');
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
      this.logger.log(`Braze: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BRAZE;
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

    this.logger.log(`Braze: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
