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
 * AIR COMPANY — AIR COMPANY is a carbon-conversion technology firm that transforms captured CO2 and hydrogen into fully-formulated synthetic fuels and chemicals, including sustainable aviation fuel..
 *
 * AIR COMPANY (branded "AIRCO") is a carbon-conversion technology
 * company that uses its proprietary AIRMADE process to hydrogenate
 * waste CO2 with hydrogen, producing synthetic fuels and chemicals
 * such as sustainable aviation fuel (SAF), ethanol, methanol, and
 * rocket fuel. Founded in 2017 by Gregory Constantine (CEO) and
 * Stafford Sheehan (CTO), the company is headquartered in Brooklyn,
 * NY, and in May 2026 announced a manufacturing and integration
 * facility in New Britain, Pennsylvania, that consolidates R&D,
 * engineering, and production. The sample roles (Chemical
 * Research/Development/Engineering, Engineer I, Lab Technician) and
 * the New Britain, PA location match this New Britain campus.
 *
 * Sector: Climate Tech / Carbon Conversion & Synthetic Fuels. HQ: Brooklyn, New York, United States.
 *
 * Highlights:
 *   - Founded in 2017 by Gregory Constantine (CEO) and Stafford
 *     Sheehan, Ph.D. (CTO)
 *   - Proprietary AIRMADE technology converts CO2 + hydrogen into
 *     synthetic fuels and chemicals (SAF, ethanol, methanol, diesel,
 *     rocket fuel)
 *   - Headquartered in Brooklyn, NY; opened a New Britain,
 *     Pennsylvania manufacturing/integration hub announced May 2026
 *   - Partnerships and contracts include JetBlue, Virgin Atlantic,
 *     NASA, and the U.S. Department of Defense Defense Innovation Unit
 *   - Recognition includes XPRIZE Carbon Removal, TIME Best
 *     Inventions, and Fast Company World Changing Ideas
 *
 * Source profile (Spec 788):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/aircompany/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'AIR COMPANY'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 4 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'AIR COMPANY';
const ID_PREFIX = 'aircompany-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'aircompany', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.AIR_COMPANY,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AIRCOMPANYService implements IScraper {
  private readonly logger = new Logger(AIRCOMPANYService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape AIR COMPANY');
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
      this.logger.log(`AIR COMPANY: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.AIR_COMPANY;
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

    this.logger.log(`AIR COMPANY: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
