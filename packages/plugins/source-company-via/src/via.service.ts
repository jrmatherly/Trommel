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
 * Via — Via builds AI-powered software and technology-enabled operations that power public transit and mobility networks for cities, transit agencies, and school districts worldwide..
 *
 * Via Transportation, Inc. is a transit technology ("TransitTech")
 * company that provides AI-powered software-as-a-service and
 * full-service operations to run more efficient, equitable public
 * transportation systems. Its platform spans fixed-route bus,
 * microtransit, paratransit, student/school transportation, and
 * autonomous-vehicle operations for cities, transit agencies, school
 * districts, universities, and corporations. Founded in 2012 by Daniel
 * Ramot and Oren Shoval, the company is headquartered in New York City
 * with major hubs in Tel Aviv and London. Via went public on the New
 * York Stock Exchange under the ticker VIA.
 *
 * Sector: TransitTech / Mobility Software (SaaS + Operations). HQ: New York City, New York, USA.
 *
 * Highlights:
 *   - Founded in 2012 by Daniel Ramot and Oren Shoval; headquartered
 *     in New York City with major engineering hubs in Tel Aviv and
 *     London
 *   - Platform covers fixed-route bus, microtransit, paratransit,
 *     student transportation, and autonomous-vehicle operations
 *   - Serves 700+ partner organizations including cities, transit
 *     agencies, school districts, universities, and corporations
 *     globally
 *   - Publicly traded on the New York Stock Exchange under ticker VIA
 *   - Board roles span Engineering, Operations, Expansion/Finance,
 *     Marketing (incl. ABM), and regional enterprise Sales (Account
 *     Directors across US regions), consistent with
 *     NYC/Remote/US-region locations
 *
 * Source profile (Spec 802):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/via/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Via'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 165 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Via';
const ID_PREFIX = 'via-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'via', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.VIA,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ViaService implements IScraper {
  private readonly logger = new Logger(ViaService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Via');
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
      this.logger.log(`Via: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.VIA;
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

    this.logger.log(`Via: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
