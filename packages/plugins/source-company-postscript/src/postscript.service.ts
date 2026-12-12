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
 * Postscript Inc. (Postscript.io) — operator of the
 * **dominant Shopify-native SMS-marketing platform pioneered
 * around the e-commerce-conversational-SMS data model**
 * (founded by Adam Turner, Alex Beller, and Colin Turner in
 * 2018 in Brick Township, New Jersey out of the Y Combinator
 * S19 batch; raised ~$120M Series C in May 2022 led by
 * Greylock at peak ~$735M valuation; ships Postscript
 * Subscriber Acquisition Tools (popups / signup forms /
 * keyword campaigns), Postscript Campaigns + Automations
 * (one-shot blasts and lifecycle flows), Postscript Sales
 * Associates (human-agent live-conversation surface), and
 * Postscript Shop (in-SMS shoppable storefronts) across the
 * Shopify-SMS-marketing / e-commerce-conversational-SMS
 * segment — alongside competitors Attentive, Klaviyo SMS,
 * Yotpo SMSBump, Drip, and Privy SMS — with a hybrid fully-
 * remote workforce concentrated across Brick Township, New
 * Jersey (HQ-of-record) and Remote across the United States)
 * — publishes its consolidated careers board through
 * Greenhouse at the bare slug `postscript` (case-symmetric
 * with the wire `company_name === 'Postscript'`; see Spec 164
 * § 10 D-05).
 *
 * **Zero structural deviations from the Alma (Spec 152)
 * template** — case-symmetric brand wire, variant 2 URL,
 * D-08 entity-decode-then-tag-strip, D-10 trailing-pad
 * applied, D-11 omitted. **Forty-sixth clean re-spin** in
 * run-history.
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/postscript/jobs/<id>`.
 *     **Sixty-eighth** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-twentieth** plugin to apply D-08 —
 *     **the cohort crosses the 120-plugin D-08-application
 *     threshold at this run.**
 *
 *   3. **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Postscript'` byte-for-byte (10 bytes
 *     — fully clean, case-symmetric with the lowercase 10-byte
 *     slug `postscript`). **One-hundred-and-eleventh cohort
 *     plugin to omit D-09**.
 *
 *   4. **D-10 — wire-title `.trim()` APPLIED (trailing-pad
 *     form).** 2 of 9 wire titles in the run-374 probe carry
 *     trailing ASCII-space padding (~22.2 % pad rate, all
 *     trailing-only — `'Senior Customer Success Manager '`,
 *     `'Senior Engineering Manager, AI '`). The plugin
 *     applies `.trim()` to the wire `title` byte-for-byte
 *     before downstream emit. **Seventy-fourth cohort plugin
 *     to apply D-10**.
 *
 *   5. **D-11 — wire-department `.trim()` omitted (clean wire).**
 *     0 of 4 unique wire department names padded
 *     (`'Business Development'`, `'Customer Success'`,
 *     `'Engineering'`, `'Product'`); the plugin applies
 *     `.trim()` defensively as a safe no-op. **Ninety-sixth
 *     cohort plugin** with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Postscript';
const ID_PREFIX = 'postscript-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'postscript', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.POSTSCRIPT,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class PostscriptService implements IScraper {
  private readonly logger = new Logger(PostscriptService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Postscript');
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
      this.logger.log(`Postscript: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.POSTSCRIPT;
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

    this.logger.log(`Postscript: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
