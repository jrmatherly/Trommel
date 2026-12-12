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
 * Ally Behavior Centers — Center-based ABA therapy provider for children with autism, with BCBA-led clinics across Maryland and Texas..
 *
 * Ally Behavior Centers is a provider of Applied Behavior Analysis
 * (ABA) therapy for children with autism, operating center-based
 * programs staffed by Board Certified Behavior Analysts (BCBAs) and
 * behavior technicians. Its hiring is concentrated in Maryland, with
 * multiple center locations including Frederick, Woodlawn, Baltimore,
 * White Marsh, and Odenton, and an additional presence in Austin,
 * Texas. Open roles emphasize clinical supervision positions such as
 * ABA Clinical Supervisor (BCBA).
 *
 * Sector: Healthcare / Autism & ABA Therapy Services. HQ: Maryland, USA.
 *
 * Highlights:
 *   - Specializes in Applied Behavior Analysis (ABA) therapy for
 *     children with autism
 *   - Operates center-based clinics staffed by Board Certified
 *     Behavior Analysts (BCBAs)
 *   - Multiple Maryland locations: Frederick, Woodlawn, Baltimore,
 *     White Marsh, and Odenton
 *   - Additional location in Austin, Texas
 *   - Recurring openings for ABA Clinical Supervisor (BCBA) roles
 *
 * Source profile (Spec 238):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/allybehaviorcenters/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Ally Behavior Centers'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 271 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Ally Behavior Centers';
const ID_PREFIX = 'allybehaviorcenters-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'allybehaviorcenters', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ALLYBEHAVIORCENTERS,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AllybehaviorcentersService implements IScraper {
  private readonly logger = new Logger(AllybehaviorcentersService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Ally Behavior Centers');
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
      this.logger.log(`Ally Behavior Centers: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ALLYBEHAVIORCENTERS;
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

    this.logger.log(`Ally Behavior Centers: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
