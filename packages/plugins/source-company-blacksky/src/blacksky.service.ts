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
 * BlackSky Technology — BlackSky is a geospatial intelligence company that operates a constellation of small Earth-observation satellites and delivers real-time imagery and analytics..
 *
 * BlackSky Technology Inc. is a space-based geospatial intelligence
 * provider that owns and operates a constellation of low-Earth-orbit
 * small satellites for high-revisit Earth observation. The company
 * delivers on-demand satellite imagery, monitoring, and AI-driven
 * analytics to government and commercial customers through its Spectra
 * software platform. BlackSky is headquartered in Herndon, Virginia,
 * with satellite design, assembly, and integration operations in the
 * Seattle area (including Tukwila, Washington). It is publicly traded
 * on the New York Stock Exchange.
 *
 * Sector: SpaceTech / Geospatial Intelligence. HQ: Herndon, Virginia, USA.
 *
 * Highlights:
 *   - Sector: space-based geospatial intelligence and Earth
 *     observation
 *   - HQ: Herndon, Virginia, USA; satellite operations in the
 *     Seattle/Tukwila, WA area
 *   - Operates a constellation of low-Earth-orbit small satellites for
 *     high-revisit imaging
 *   - Spectra software platform for on-demand imagery, monitoring, and
 *     AI analytics
 *   - Serves government and commercial customers; publicly traded
 *     (NYSE)
 *
 * Source profile (Spec 759):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/blacksky/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'BlackSky Technology'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 31 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'BlackSky Technology';
const ID_PREFIX = 'blacksky-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'blacksky', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BLACKSKY_TECHNOLOGY,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BlackSkyTechnologyService implements IScraper {
  private readonly logger = new Logger(BlackSkyTechnologyService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape BlackSky Technology');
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
      this.logger.log(`BlackSky Technology: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BLACKSKY_TECHNOLOGY;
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

    this.logger.log(`BlackSky Technology: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
