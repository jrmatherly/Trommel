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
 * Dialpad, Inc. — operator of the **dominant AI-native
 * business-communications platform pioneered around the
 * unified-AI-voice-meetings-messaging-contact-center data
 * model** (founded by Craig Walker in 2011 in San Francisco;
 * raised ~$415M across rounds at peak ~$2.2B valuation in
 * December 2021 led by ICONIQ Capital and OMERS Growth Equity;
 * ships Dialpad Ai Voice (business phone), Ai Meetings, Ai
 * Sales, Ai Contact Center, TalkIQ-derived real-time-
 * transcription / sentiment, and Dialpad Ai Recap across the
 * AI-business-communications / UCaaS / CCaaS / contact-center
 * segment — alongside competitors RingCentral, 8x8, Cisco
 * Webex, Zoom Phone, Microsoft Teams Phone, Vonage, and
 * Twilio Flex — with a hybrid distributed workforce
 * concentrated across San Francisco (HQ), Vancouver BC, Tokyo,
 * London, Bangalore, Tel Aviv, and Remote across the United
 * States, Canada, the United Kingdom, the European Union,
 * Japan, Israel, and the Asia-Pacific region) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `dialpad` (case-symmetric with the wire `company_name
 * === 'Dialpad'`; see Spec 126 § 10 D-05).
 *
 * **Zero structural deviations from the Branch (Spec 121)
 * template** — making this the **twenty-eighth** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. All five primary axes share with Branch,
 * with a **first-cohort D-11 sub-axis observation** (numeric-
 * prefix-with-hyphen-separator dept naming):
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/dialpad/jobs/<id>`.
 *     **Forty-fifth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Eighty-second** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Dialpad'` byte-for-byte (7 bytes —
 *     fully clean, case-symmetric with the lowercase 7-byte
 *     slug `dialpad`). **Seventy-third cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 86 wire
 *     titles padded; the plugin emits `listing.title` byte-
 *     for-byte without a `.trim()`. **Twenty-fifth cohort
 *     plugin to omit D-10**.
 *
 *   - **D-11 — fully-clean department pass-through with
 *     FIRST-COHORT numeric-prefix-with-hyphen-separator dept
 *     naming sub-axis.** 0 of 86 wire department names padded
 *     across 33 unique departments — but **all 33 follow a
 *     `<numeric_code> - <name>` convention with hyphen
 *     separator** (`'120 - Product Operations'`, `'130 -
 *     Customer Support'`, `'140 - Customer Success'`, `'150 -
 *     Professional Services'`, `'211 - Product Engineering'`,
 *     `'214 - AI Engineering'`, `'410 - Marketing'`, `'515 -
 *     Enterprise Sales'`, `'620 - Legal'`, `'635 - Talent
 *     Acquisition'`, `'640 - IT'`, plus 22 others). **Distinct
 *     from Constant Contact's numeric-prefix-with-space-only-
 *     separator** (`'100 Engineering'`). **First cohort
 *     observation of the hyphen-separator variant**. Standard
 *     pass-through preserves the bytes byte-for-byte. **Sixty-
 *     fifth cohort plugin** with fully-clean department pass-
 *     through.
 */
const COMPANY_NAME = 'Dialpad';
const ID_PREFIX = 'dialpad-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'dialpad', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.DIALPAD,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class DialpadService implements IScraper {
  private readonly logger = new Logger(DialpadService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Dialpad');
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
      this.logger.log(`Dialpad: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.DIALPAD;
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

    this.logger.log(`Dialpad: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
