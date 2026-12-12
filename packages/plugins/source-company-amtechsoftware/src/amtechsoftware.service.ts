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
 * Amtech Software — ERP and MES software for corrugated, folding carton, and label packaging manufacturers..
 *
 * Amtech Software is an enterprise software provider serving the
 * packaging manufacturing industry, with ERP and manufacturing
 * execution system (MES) products built for corrugated, folding
 * carton, and label producers. Founded in 1981 and headquartered in
 * Fort Washington, Pennsylvania, its platform spans estimating,
 * planning, production, inventory, purchasing, and plant-floor
 * execution. The hiring footprint across India, the United Kingdom,
 * and the United States, with roles in technology, product, marketing,
 * customer operations, application support, and network services,
 * reflects a globally distributed software and support organization.
 *
 * Sector: Enterprise software (manufacturing ERP/MES for packaging). HQ: Fort Washington, Pennsylvania, United States.
 *
 * Highlights:
 *   - Industry-specific ERP/MES platform for the packaging sector
 *     (corrugated, folding carton, labels)
 *   - Operating since 1981 with deep vertical focus on packaging
 *     manufacturing
 *   - Product suite includes EnCore and Axiom ERP covering estimating
 *     through plant-floor execution
 *   - Distributed hiring across India, the UK, and the US spanning
 *     engineering, product, support, and operations
 *   - Cloud and infrastructure roles (Cloud Architect, Network
 *     Services) indicate cloud-oriented delivery
 *
 * Source profile (Spec 264):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/amtechsoftware/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Amtech Software'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 12 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Amtech Software';
const ID_PREFIX = 'amtechsoftware-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'amtechsoftware', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.AMTECHSOFTWARE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AmtechsoftwareService implements IScraper {
  private readonly logger = new Logger(AmtechsoftwareService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Amtech Software');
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
      this.logger.log(`Amtech Software: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.AMTECHSOFTWARE;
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

    this.logger.log(`Amtech Software: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
