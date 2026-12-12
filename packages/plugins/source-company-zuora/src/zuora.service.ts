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
 * Zuora — Zuora provides cloud-based subscription management and quote-to-cash software that helps enterprises launch, bill, collect, and recognize revenue for recurring-revenue and consumption-based business models..
 *
 * Zuora, Inc. is an American enterprise software company headquartered
 * in Redwood City, California, that builds a quote-to-cash and
 * subscription-management platform automating recurring billing,
 * collections, quoting, revenue recognition, and subscription metrics.
 * Founded in 2007 by Tien Tzuo, it went public on the NYSE in 2018
 * under the ticker ZUO. In 2025 it was taken private by private-equity
 * firm Silver Lake together with Singapore's sovereign wealth fund
 * GIC. The global hiring footprint (Tokyo, Chennai, Costa Rica) and
 * roles such as Account Executive, AI Solutions Engineer, and Customer
 * Solution Engineer are consistent with its worldwide enterprise-SaaS
 * sales and engineering operations.
 *
 * Sector: Enterprise SaaS / Subscription Billing & Quote-to-Cash. HQ: Redwood City, California, USA.
 *
 * Highlights:
 *   - Headquartered in Redwood City, California; founded in 2007 by
 *     CEO Tien Tzuo
 *   - Flagship products include Zuora Billing, Zuora Revenue, and
 *     Zuora CPQ for the full quote-to-cash lifecycle
 *   - Listed on the NYSE in 2018 (ticker ZUO) before going private
 *   - Taken private in 2025 by Silver Lake and Singapore's GIC
 *   - Operates globally with offices and hiring across the Americas,
 *     EMEA, and APAC (e.g., Tokyo, Chennai, Costa Rica)
 *
 * Source profile (Spec 803):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/zuora/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Zuora'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 34 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Zuora';
const ID_PREFIX = 'zuora-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'zuora', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ZUORA,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ZuoraService implements IScraper {
  private readonly logger = new Logger(ZuoraService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Zuora');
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
      this.logger.log(`Zuora: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ZUORA;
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

    this.logger.log(`Zuora: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
