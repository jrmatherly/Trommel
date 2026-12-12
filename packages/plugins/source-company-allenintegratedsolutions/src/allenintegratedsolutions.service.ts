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
 * Allen Integrated Solutions — Woman- and veteran-owned federal contractor delivering GEOINT, engineering, and intelligence-mission support..
 *
 * Allen Integrated Solutions LLC (AIS) is a U.S. federal government
 * services contractor providing engineering, analytics, and
 * operational support to the Intelligence Community and Department of
 * Defense, with a focus on geospatial intelligence (GEOINT), systems
 * engineering and integration, multi-intelligence analysis, and
 * mission operations. It is a woman-owned and veteran-owned small
 * business that supports the National Geospatial-Intelligence Agency
 * (NGA) and related national-security customers. Open roles (e.g.,
 * Business Analyst positions tied to FISMA auditing and commercial
 * GEOINT systems) and hiring locations clustered around NGA and IC
 * sites in Virginia, Missouri, Maryland, and Washington, D.C. are
 * consistent with this mission profile.
 *
 * Sector: Government Services / Defense & Intelligence Contracting. HQ: Stafford, Virginia, United States.
 *
 * Highlights:
 *   - Focuses on geospatial intelligence (GEOINT), systems
 *     engineering, and multi-intelligence analysis for IC and DoD
 *     customers
 *   - Supports the National Geospatial-Intelligence Agency (NGA) and
 *     broader Intelligence Community
 *   - Woman-owned and veteran-owned small business
 *   - Roles span federal compliance (FISMA audit) and commercial
 *     GEOINT systems analysis
 *   - Hiring concentrated near NGA/IC sites: Springfield VA, St. Louis
 *     MO, Chantilly VA, Annapolis Junction MD, Charlottesville VA, and
 *     Washington DC
 *
 * Source profile (Spec 234):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/allenintegratedsolutions/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Allen Integrated Solutions'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 54 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Allen Integrated Solutions';
const ID_PREFIX = 'allenintegratedsolutions-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'allenintegratedsolutions', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ALLENINTEGRATEDSOLUTIONS,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AllenintegratedsolutionsService implements IScraper {
  private readonly logger = new Logger(AllenintegratedsolutionsService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Allen Integrated Solutions');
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
      this.logger.log(`Allen Integrated Solutions: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ALLENINTEGRATEDSOLUTIONS;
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

    this.logger.log(`Allen Integrated Solutions: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
