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
 * SES AI — SES AI develops and manufactures high-performance Li-Metal rechargeable batteries for electric vehicles, aviation, and other applications, using AI to accelerate battery R&D and manufacturing..
 *
 * SES AI Corp. (NYSE: SES) is a developer and manufacturer of
 * high-performance Lithium-Metal (Li-Metal) rechargeable batteries for
 * electric vehicles, urban air mobility, and other applications.
 * Founded in 2012 with roots at MIT, the company is headquartered in
 * Woburn, Massachusetts (Greater Boston) and operates facilities in
 * Shanghai, plus Singapore and Seoul. It positions itself as
 * integrating AI across battery R&D, materials discovery, cell design,
 * manufacturing, and battery health/safety monitoring. The board name
 * "SES" maps to the publicly traded brand SES AI.
 *
 * Sector: Battery Technology / EV Energy Storage (Li-Metal). HQ: Woburn, Massachusetts, USA.
 *
 * Highlights:
 *   - Publicly traded on the NYSE under ticker SES
 *   - Headquartered in Woburn, MA (Greater Boston) with operations in
 *     Shanghai, Singapore, and Seoul
 *   - Founded in 2012 with origins at MIT
 *   - Develops Li-Metal rechargeable batteries for EVs and electric
 *     aviation
 *   - Applies AI/ML across battery R&D, materials chemistry, and
 *     manufacturing
 *
 * Source profile (Spec 796):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/sesai/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'SES AI'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 43 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'SES AI';
const ID_PREFIX = 'sesai-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'sesai', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.SES_AI,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class SESAIService implements IScraper {
  private readonly logger = new Logger(SESAIService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape SES AI');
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
      this.logger.log(`SES AI: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.SES_AI;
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

    this.logger.log(`SES AI: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
