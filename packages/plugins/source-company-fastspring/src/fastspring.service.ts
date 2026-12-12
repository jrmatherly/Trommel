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
 * FastSpring — FastSpring is a merchant-of-record commerce platform that handles global payments, subscriptions, tax compliance, and localized checkout for software and SaaS companies..
 *
 * FastSpring is a privately held digital commerce company founded in
 * 2005 and headquartered in Santa Barbara, California, with additional
 * offices in Amsterdam, Belfast, and Halifax. As a merchant of record,
 * FastSpring becomes the legal seller in the payment flow, bundling
 * global payment processing, subscription management, fraud
 * prevention, sales tax collection/remittance, and localized branded
 * checkout into a single platform for software, SaaS, and
 * digital-product vendors. The company is backed by technology-focused
 * private equity firm Accel-KKR. The sampled roles (Payment Operations
 * Specialist, Software Engineer - Payments, and an APAC Account
 * Executive based in Singapore) and locations align with its
 * payments-platform business and global footprint.
 *
 * Sector: Fintech / Merchant-of-Record Commerce & Subscription Billing. HQ: Santa Barbara, California, United States.
 *
 * Highlights:
 *   - Founded in 2005; headquartered in Santa Barbara, California,
 *     with offices in Amsterdam, Belfast, and Halifax
 *   - Operates a merchant-of-record (MoR) model, becoming the legal
 *     seller to handle payments, tax, and compliance on behalf of
 *     vendors
 *   - Serves software vendors, SaaS startups, app developers, and
 *     digital-product/online-education businesses
 *   - Bundles global payment processing, subscription/recurring
 *     billing, fraud prevention, and sales-tax remittance into one
 *     platform
 *   - Backed by private equity firm Accel-KKR
 *
 * Source profile (Spec 793):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/fastspring/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'FastSpring'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 5 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'FastSpring';
const ID_PREFIX = 'fastspring-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'fastspring', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.FASTSPRING,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class FastSpringService implements IScraper {
  private readonly logger = new Logger(FastSpringService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape FastSpring');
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
      this.logger.log(`FastSpring: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.FASTSPRING;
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

    this.logger.log(`FastSpring: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
