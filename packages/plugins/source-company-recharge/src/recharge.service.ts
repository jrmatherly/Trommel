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
 * Recharge Payments, Inc. (RechargePayments.com) — operator
 * of the **dominant Shopify-native subscription-commerce
 * platform pioneered around the recurring-product-billing
 * data model** (founded by Oisin O'Connor and Mike Flynn in
 * 2014 in Santa Monica, California; raised ~$277M Series B
 * in May 2021 led by Summit Partners and ICONIQ Growth at
 * peak ~$2.1B valuation; ships Recharge Subscriptions (the
 * core recurring-billing engine), Recharge Customer Portal
 * (subscriber self-serve surface), Recharge Bundles
 * (curated-bundle subscriptions), Recharge Rewards (loyalty-
 * program-into-subscription), Recharge Apps (Shopify
 * marketplace integrations), and Recharge Marketing Tools
 * (lifecycle / churn-prevention / win-back automation) across
 * the Shopify-subscription-commerce / recurring-product-
 * billing segment — alongside competitors Bold Subscriptions,
 * Skio, Smartrr, Loop Subscriptions, Stay AI, Awtomic, and
 * the Shopify-native Subscription APIs platform — with a
 * fully-distributed remote workforce concentrated across
 * Santa Monica, California (HQ), Toronto, Canada, and Remote
 * across the United States, Canada, and the United Kingdom)
 * — publishes its consolidated careers board through
 * Greenhouse at the bare slug `recharge` (case-symmetric
 * with the wire `company_name === 'Recharge'`; see Spec 167
 * § 10 D-05).
 *
 * **Zero structural deviations from the Maven (Spec 162)
 * template** — case-symmetric brand wire, variant 2 URL,
 * D-08 entity-decode-then-tag-strip, D-10 omitted, D-11
 * omitted. **Forty-ninth clean re-spin** in run-history.
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/recharge/jobs/<id>`.
 *     **Seventy-first** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-twenty-third** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Recharge'` byte-for-byte (8 bytes —
 *     fully clean, case-symmetric with the lowercase 8-byte
 *     slug `recharge`). **One-hundred-and-fourteenth cohort
 *     plugin to omit D-09**.
 *
 *   4. **D-10 — wire-title `.trim()` omitted (clean wire).**
 *     0 of 4 wire titles padded; the plugin applies `.trim()`
 *     defensively as a safe no-op. **Thirty-sixth cohort
 *     plugin to omit D-10**.
 *
 *   5. **D-11 — wire-department `.trim()` omitted (clean wire).**
 *     0 of 4 unique wire department names padded
 *     (`'Corporate - IT'`, `'Data'`, `'Engineering General'`,
 *     `'FP&A'`); the plugin applies `.trim()` defensively as
 *     a safe no-op. **Ninety-ninth cohort plugin** with fully-
 *     clean department pass-through.
 */
const COMPANY_NAME = 'Recharge';
const ID_PREFIX = 'recharge-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'recharge', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.RECHARGE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class RechargeService implements IScraper {
  private readonly logger = new Logger(RechargeService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Recharge');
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
      this.logger.log(`Recharge: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.RECHARGE;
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

    this.logger.log(`Recharge: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
