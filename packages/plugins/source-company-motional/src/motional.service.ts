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
 * Motional — Autonomous vehicle technology company developing driverless systems for ride-hail and delivery.
 *
 * Motional is an American autonomous vehicle company that develops and
 * commercializes driverless technology, including the hardware,
 * software, and machine learning systems that enable vehicles to
 * operate without a human driver. Founded in 2020 as a joint venture
 * between Hyundai Motor Group and Aptiv, the company designs SAE Level
 * 4 self-driving systems for applications such as robotaxi
 * ride-hailing and autonomous delivery. Motional conducts public-road
 * testing and operations across multiple U.S. cities and maintains
 * engineering and operational sites internationally.
 *
 * Sector: Autonomous Vehicles / Robotics. HQ: Boston, Massachusetts, USA.
 *
 * Highlights:
 *   - Founded in 2020 as a Hyundai Motor Group and Aptiv joint venture
 *   - Develops SAE Level 4 driverless technology
 *   - Headquartered in Boston with sites in Pittsburgh, Las Vegas,
 *     Santa Monica, Singapore, and Seoul
 *   - Builds full-stack AV hardware, software, and ML driving systems
 *   - Targets robotaxi ride-hail and autonomous delivery use cases
 *
 * Source profile (Spec 748):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/motional/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Motional'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 103 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Motional';
const ID_PREFIX = 'motional-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'motional', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.MOTIONAL,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class MotionalService implements IScraper {
  private readonly logger = new Logger(MotionalService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Motional');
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
      this.logger.log(`Motional: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.MOTIONAL;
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

    this.logger.log(`Motional: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
