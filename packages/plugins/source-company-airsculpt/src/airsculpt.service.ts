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
 * AirSculpt — Publicly traded body-contouring clinic network behind the AirSculpt procedure.
 *
 * AirSculpt (AirSculpt Technologies, Inc., NASDAQ: AIRS) operates a
 * network of US clinics offering its proprietary AirSculpt
 * body-contouring and minimally invasive fat-transfer procedures,
 * marketed under the Elite Body Sculpture brand. The company runs
 * physician-staffed centers across multiple metropolitan areas and is
 * publicly traded. Hiring spans clinical roles (nurses and
 * surgical/medical assistants), aesthetic sales consultants, plus
 * operations and marketing functions tied to expanding its clinic
 * footprint.
 *
 * Sector: Healthcare / Aesthetic medicine. HQ: Miami Beach, Florida, United States.
 *
 * Highlights:
 *   - Operates US clinics performing proprietary AirSculpt minimally
 *     invasive body-contouring and fat-transfer procedures
 *   - Publicly traded on NASDAQ under ticker AIRS (AirSculpt
 *     Technologies, Inc.)
 *   - Clinical hiring for nurses and medical/surgical assistants
 *     alongside aesthetic sales consultants
 *   - Multi-city US footprint including Philadelphia, White Plains,
 *     Orlando, Denver, and Edina
 *   - Also operates under the Elite Body Sculpture brand
 *
 * Source profile (Spec 216):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/airsculpt/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'AirSculpt'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 30 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'AirSculpt';
const ID_PREFIX = 'airsculpt-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'airsculpt', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.AIRSCULPT,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AirsculptService implements IScraper {
  private readonly logger = new Logger(AirsculptService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape AirSculpt');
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
      this.logger.log(`AirSculpt: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.AIRSCULPT;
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

    this.logger.log(`AirSculpt: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
