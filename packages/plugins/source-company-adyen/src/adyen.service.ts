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
 * Adyen N.V. — operator of the dominant European payment-
 * processing platform pioneered around the unified-acquiring-and-
 * issuing single-payment-platform data model (founded by Pieter
 * van der Does and Arnout Schuijff in 2006 in Amsterdam; IPO'd
 * on Euronext Amsterdam as `ADYEN` in June 2018; ships a unified
 * acquiring + issuing + risk-management + tokenisation product
 * across the merchant-payments segment — alongside competitors
 * Stripe, Worldpay, PayPal Braintree, Checkout.com, and Block —
 * with a hybrid distributed workforce concentrated across
 * Amsterdam, San Francisco, Singapore, São Paulo, and Remote
 * across Europe, the Americas, and Asia-Pacific) — publishes its
 * consolidated careers board through Greenhouse at the bare slug
 * `adyen` (the lowercase brand name; case-symmetric with the
 * wire `company_name === 'Adyen'`; see Spec 090 § 10 D-05).
 *
 * **Zero structural deviations from the Marqeta (Spec 084)
 * template** — making this the **eighth** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-
 * spin (after Coursera off Chime at run #278, Flexport off Faire
 * at run #280, Glossier off Flexport at run #282, Marqeta off
 * Calendly at run #294, New Relic off Maven Clinic at run #295,
 * Scopely off Marqeta at run #297, and Typeform-which-was-
 * actually-one-deviation off Lattice at run #299).
 *
 * **First plugin in the sixth fresh probe sweep.** The run-300
 * probe sweep across ~80 candidate slugs found 17 fresh non-
 * empty live hits forming the new candidate pool: adyen,
 * benevity, billcom, bobbie, cerebral, coalition,
 * dollarshaveclub, hellofresh, misfitsmarket, monzo, n26,
 * planetscale, sofi, stockx, sweetgreen, xai, plus 2 deferred-
 * empty (gather, calm).
 *
 * Shared with Marqeta:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/adyen/jobs/<id>`.
 *     **Twenty-second** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Forty-sixth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Adyen'` byte-for-byte (5 bytes — fully
 *     clean, case-symmetric with the lowercase slug). **Thirty-
 *     ninth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied.** 26 of 260 wire
 *     titles in the run-300 probe carry trailing ASCII-space
 *     padding (~10 % pad rate). **Twenty-fifth cohort plugin to
 *     apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 260
 *     wire department names padded (`'Account Management'`,
 *     `'Finance'`, `'Merchant Operations'`, `'Infrastructure'`,
 *     `'Compliance'`, etc. — clean multi-token forms with
 *     internal whitespace). **Thirty-fifth cohort plugin** with
 *     fully-clean department pass-through.
 */
const COMPANY_NAME = 'Adyen';
const ID_PREFIX = 'adyen-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'adyen', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ADYEN,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AdyenService implements IScraper {
  private readonly logger = new Logger(AdyenService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Adyen');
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
      this.logger.log(`Adyen: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ADYEN;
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

    this.logger.log(`Adyen: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
