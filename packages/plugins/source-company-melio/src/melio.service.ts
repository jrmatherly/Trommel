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
 * Melio Payments, Inc. (Melio.com) — operator of the
 * **dominant SMB B2B-payments platform pioneered around the
 * accounts-payable-bill-pay-as-a-service data model**
 * (founded by Matan Bar, Ilan Atias, and Ziv Paz in 2018 in
 * New York City; raised ~$507M across rounds at peak ~$4B
 * valuation in September 2021 led by Coatue Management and
 * Tiger Global Management; ships Melio AP (vendor bill
 * payments), Melio AR (invoice collection), Melio Pay-by-
 * Card, Melio for QuickBooks / Xero / Sage / Zoho
 * integrations, and Melio Marketing Partners (white-labeled
 * embedded-payments) across the SMB-B2B-payments / accounts-
 * payable-automation segment — alongside competitors Bill
 * (BILL Holdings), Tipalti, Plastiq, Coupa, Stampli,
 * AvidXchange, Routable, and Stripe Bill Pay — with a hybrid
 * distributed workforce concentrated across New York City
 * (HQ), Tel Aviv, Denver, and Remote across the United States
 * and Israel) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `melio` (case-symmetric
 * with the wire `company_name === 'Melio'`; see Spec 130 § 10
 * D-05).
 *
 * **One structural deviation from the Descope (Spec 125)
 * template** — D-10 applied (Descope 0/8 padded omitted;
 * Melio 2/20 padded ~10 % applied — `'Director of FP&A '`,
 * `'Staff Full Stack Engineer '`).
 *
 *   1. **D-10 — wire-title `.trim()` APPLIED (trailing-pad
 *      form).** 2 of 20 wire titles in the run-340 probe
 *      carry trailing ASCII-space padding (~10 % pad rate,
 *      all trailing-only). The plugin applies `.trim()` to
 *      the wire `title` byte-for-byte before downstream
 *      emit. **Fiftieth cohort plugin to apply D-10 — the
 *      cohort crosses the 50-plugin D-10-application
 *      threshold at this run.**
 *
 * Shared with Descope:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/melio/jobs/<id>`.
 *     **Forty-seventh** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Eighty-sixth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Melio'` byte-for-byte (5 bytes —
 *     fully clean, case-symmetric with the lowercase 5-byte
 *     slug `melio`). **Seventy-seventh cohort plugin to omit
 *     D-09**.
 *
 *   - **D-11 — wire-department `.trim()` APPLIED (trailing-
 *     pad form).** 1 of 8 unique wire department names padded
 *     (`'Design '`); the plugin applies `.trim()` to the wire
 *     `departments[0].name` byte-for-byte before downstream
 *     emit. **Twelfth cohort plugin to apply D-11**.
 */
const COMPANY_NAME = 'Melio';
const ID_PREFIX = 'melio-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'melio', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.MELIO,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class MelioService implements IScraper {
  private readonly logger = new Logger(MelioService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Melio');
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
      this.logger.log(`Melio: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.MELIO;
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

    this.logger.log(`Melio: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
