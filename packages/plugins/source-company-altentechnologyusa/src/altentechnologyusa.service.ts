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
 * ALTEN Technology USA — US engineering and technology consultancy serving aerospace, automotive, robotics, and life sciences clients..
 *
 * ALTEN Technology USA is the United States arm of ALTEN, a
 * France-based engineering and technology consulting group that
 * provides outsourced product development and engineering services to
 * clients in regulated, hardware-intensive industries. Its US hiring
 * spans aerospace, automotive, robotics and automation, and life
 * sciences, with technical roles such as aircraft exterior lighting
 * engineers alongside business development and sales positions. The
 * company staffs project teams across multiple US engineering hubs,
 * including locations in Colorado, North Carolina, Michigan, Vermont,
 * and California.
 *
 * Sector: Engineering and technology consulting. HQ: Westminster, CO, United States (US operations); ALTEN group based in France.
 *
 * Highlights:
 *   - US entity of ALTEN, a France-based engineering services group
 *   - Hires across aerospace, automotive, robotics/automation, and
 *     life sciences
 *   - Technical roles include aircraft exterior lighting and product
 *     engineering
 *   - Multi-site US footprint: Colorado, North Carolina, Michigan,
 *     Vermont, California
 *   - Combines engineering delivery with business development/sales
 *     functions
 *
 * Source profile (Spec 247):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/altentechnologyusa/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'ALTEN Technology USA'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 139 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'ALTEN Technology USA';
const ID_PREFIX = 'altentechnologyusa-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'altentechnologyusa', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ALTENTECHNOLOGYUSA,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AltentechnologyusaService implements IScraper {
  private readonly logger = new Logger(AltentechnologyusaService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape ALTEN Technology USA');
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
      this.logger.log(`ALTEN Technology USA: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ALTENTECHNOLOGYUSA;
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

    this.logger.log(`ALTEN Technology USA: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
