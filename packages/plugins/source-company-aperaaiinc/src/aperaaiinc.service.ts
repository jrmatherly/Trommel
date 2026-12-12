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
 * Apera AI Inc — AI-powered 4D vision software that guides industrial robots for bin picking, assembly, and machine tending..
 *
 * Apera AI is a Vancouver, British Columbia-based company that
 * develops AI-powered vision software for industrial robotics. Its
 * core "4D Vision" technology and Vue software guide robots in tasks
 * such as bin picking, assembly, machine tending, sorting, and
 * packaging using camera input and machine learning for object
 * recognition and collision-free path planning. The software is sold
 * to manufacturers and is compatible with multiple major industrial
 * robot brands. Hiring signals span Engineering, Sales, Customer
 * Success, Marketing, and Finance, with field business-development
 * roles across US states and additional presence in Mexico, Poland,
 * and Detroit.
 *
 * Sector: Industrial Robotics / Computer Vision Software. HQ: Vancouver, British Columbia, Canada.
 *
 * Highlights:
 *   - Flagship Apera Vue software provides 4D vision for robotic bin
 *     picking, assembly, machine tending, sorting, and packaging
 *   - Vision system uses AI/ML for object recognition, pose
 *     estimation, and collision-free path planning, compatible with
 *     major industrial robot brands
 *   - Headquartered in Vancouver, BC, with broader hiring footprint
 *     including US states, Mexico, Poland, and Detroit
 *   - B2B go-to-market: field business-development roles plus Customer
 *     Success, Marketing, Engineering, and Finance teams
 *   - Targets discrete-manufacturing automation use cases for
 *     industrial robot deployments
 *
 * Source profile (Spec 279):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/aperaaiinc/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Apera AI Inc'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 14 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Apera AI Inc';
const ID_PREFIX = 'aperaaiinc-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'aperaaiinc', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.APERAAIINC,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AperaaiincService implements IScraper {
  private readonly logger = new Logger(AperaaiincService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Apera AI Inc');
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
      this.logger.log(`Apera AI Inc: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.APERAAIINC;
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

    this.logger.log(`Apera AI Inc: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
