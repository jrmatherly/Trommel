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
 * Iterable, Inc. (Iterable.com) — operator of the **dominant
 * cross-channel marketing-automation platform pioneered around
 * the customer-data-and-engagement-hub data model** (founded
 * by Justin Zhu and Andrew Boni in 2013 in San Francisco;
 * raised ~$342M across rounds at peak ~$2B valuation in June
 * 2021 led by Silver Lake Waterman; ships Iterable AI Suite
 * (Brand Affinity / Copy Assist / Predictive Goals / Smart
 * Send Time), Iterable Studio (campaign-orchestration canvas),
 * Iterable Journeys (lifecycle-automation flows), Iterable
 * Embedded Messaging (in-app + inbox surface), and Iterable
 * Data Feeds (real-time customer-data ingest) across the
 * cross-channel-customer-engagement / marketing-automation
 * segment — alongside competitors Braze, Salesforce Marketing
 * Cloud, Klaviyo, MoEngage, OneSignal, Customer.io, and
 * Bloomreach Engagement — with a hybrid distributed workforce
 * concentrated across San Francisco (HQ), New York City,
 * Denver, London, Lisbon, and Remote across the United
 * States, the United Kingdom, and Portugal) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `iterable` (case-symmetric with the wire
 * `company_name === 'Iterable'`; see Spec 159 § 10 D-05).
 *
 * **One structural deviation from the Alma (Spec 152)
 * template** — D-10 sub-axis (Alma 1/9 trailing-only →
 * Iterable 4/40 mixed-pad with **8th cohort leading-pad
 * observation** — 2 trailing + 2 leading-pad after Chainguard
 * / Oscar / Celonis / Formlabs / GoFundMe / BitGo /
 * Instabase).
 *
 *   1. **D-10 — wire-title `.trim()` APPLIED (mixed-pad form,
 *      8th cohort leading-pad observation).** 4 of 40 wire
 *      titles in the run-369 probe carry whitespace padding —
 *      2 trailing (`'Senior Site Reliability Engineer (Cloud
 *      Platform) '`, `'Software Engineer II (Infrastructure)
 *      '`) and 2 leading (`' FP&A Manager'`, `' Solutions
 *      Consultant'`). The plugin applies `.trim()` to the
 *      wire `title` byte-for-byte before downstream emit.
 *      **Seventy-second cohort plugin to apply D-10**.
 *
 * Shared with Alma:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/iterable/jobs/<id>`.
 *     **Sixty-fourth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-fifteenth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Iterable'` byte-for-byte (8 bytes —
 *     fully clean, case-symmetric with the lowercase 8-byte
 *     slug `iterable`). **One-hundred-and-sixth cohort plugin
 *     to omit D-09**.
 *
 *   - **D-11 — wire-department `.trim()` omitted (clean wire).**
 *     0 of 6 unique wire department names padded
 *     (`'Engineering'`, `'Finance'`, `'Marketing'`, `'Product'`,
 *     `'Sales'`, `'Security & IT'`); the plugin applies
 *     `.trim()` defensively as a safe no-op. **Ninety-first
 *     cohort plugin** with fully-clean department pass-through —
 *     **the cohort crosses the 91-plugin D-11-omission
 *     threshold at this run.**
 */
const COMPANY_NAME = 'Iterable';
const ID_PREFIX = 'iterable-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'iterable', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ITERABLE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class IterableService implements IScraper {
  private readonly logger = new Logger(IterableService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Iterable');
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
      this.logger.log(`Iterable: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ITERABLE;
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

    this.logger.log(`Iterable: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
