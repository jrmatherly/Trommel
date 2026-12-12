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
 * FIS® Amount™ — Digital account origination and lending platform for banks and credit unions, now part of FIS..
 *
 * Amount is a Chicago-based banking technology provider whose cloud
 * platform powers digital account opening, loan origination, and
 * decisioning for banks and credit unions across deposits, lending,
 * and cards. Founded in 2019 and spun out of online lender Avant in
 * 2020, the company offers built-in fraud, verification, and
 * risk-mitigation tooling integrated with external data sources. In
 * September 2025 it was acquired by financial-technology firm FIS and
 * now operates under the FIS Amount brand while maintaining its
 * Chicago headquarters. Open roles spanning Product Management,
 * Quality Engineering, Customer Success, Sales Engineering, and
 * Production Support reflect an enterprise SaaS organization serving
 * regulated financial institutions.
 *
 * Sector: Financial technology (digital banking and lending software). HQ: Chicago, IL, USA.
 *
 * Highlights:
 *   - Cloud SaaS for digital account opening, loan origination, and
 *     decisioning across deposits, lending, and cards
 *   - Serves banks and credit unions with built-in fraud, identity,
 *     and income verification tooling
 *   - Founded 2019, spun out of online lender Avant in 2020
 *   - Acquired by FIS in September 2025; operates as FIS Amount
 *   - Headquartered in Chicago with remote US hiring across product,
 *     engineering, and customer-facing teams
 *
 * Source profile (Spec 263):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/amount/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'FIS® Amount™'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 7 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'FIS® Amount™';
const ID_PREFIX = 'amount-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'amount', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.AMOUNT,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AmountService implements IScraper {
  private readonly logger = new Logger(AmountService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape FIS® Amount™');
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
      this.logger.log(`FIS® Amount™: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.AMOUNT;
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

    this.logger.log(`FIS® Amount™: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
