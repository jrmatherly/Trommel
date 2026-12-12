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
 * Arbor Energy — Arbor Energy builds baseload power systems that generate carbon-negative electricity by combusting biomass-derived fuel in high-pressure oxy-combustion turbomachinery and permanently sequestering the captured CO2..
 *
 * Arbor Energy (arbor.co) is a climate-tech company developing a
 * scalable, low-cost approach to Bioenergy with Carbon Capture and
 * Storage (BECCS) using technology derived from modern rocket engines.
 * Its system gasifies biomass and combusts the resulting fuel with
 * pure oxygen in a high-pressure cycle, producing baseload electricity
 * while capturing CO2 for permanent geologic storage. The company is
 * headquartered in El Segundo, California, with additional
 * hardware/test operations in San Bernardino, and its engineering
 * roles center on combustion, turbomachinery, heat transfer, and
 * high-pressure-gas testing. Note: this is the power/carbon-removal
 * startup, distinct from other businesses sharing the "Arbor" name.
 *
 * Sector: Climate Tech / Carbon-Negative Power (BECCS). HQ: El Segundo, California, USA.
 *
 * Highlights:
 *   - Develops carbon-negative baseload power via BECCS using
 *     rocket-engine-derived oxy-combustion technology
 *   - Headquartered in El Segundo, CA with hardware and test
 *     operations in San Bernardino, CA
 *   - Engineering focus spans combustion analysis, turbomachinery,
 *     heat transfer, and high-pressure-gas testing
 *   - Roles are on-site, reflecting the deep hardware-engineering
 *     nature of the work
 *   - Operates both a Greenhouse and a Lever careers presence under
 *     the 'arborenergy' identifier
 *
 * Source profile (Spec 789):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/arborenergy/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Arbor Energy'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 19 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Arbor Energy';
const ID_PREFIX = 'arborenergy-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'arborenergy', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ARBOR_ENERGY,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ArborEnergyService implements IScraper {
  private readonly logger = new Logger(ArborEnergyService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Arbor Energy');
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
      this.logger.log(`Arbor Energy: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ARBOR_ENERGY;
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

    this.logger.log(`Arbor Energy: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
