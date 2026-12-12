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
 * Apollo Behavior  — Georgia provider of center-based ABA therapy and autism services for children..
 *
 * Apollo Behavior is a Georgia-based provider of applied behavior
 * analysis (ABA) therapy and autism services for children. It operates
 * center-based locations across the metropolitan Atlanta area and
 * surrounding cities such as Canton, Sugar Hill, Cumming, Duluth, and
 * Columbus, and also offers in-home and telehealth services on a
 * limited basis. Treatment is delivered by Board Certified Behavior
 * Analysts (BCBAs) supported by Registered Behavior Technicians
 * (RBTs). The company hires clinical and corporate staff and runs a
 * BCBA relocation program for candidates moving to Georgia.
 *
 * Sector: Healthcare - Autism / ABA Therapy Services. HQ: Atlanta, Georgia, USA.
 *
 * Highlights:
 *   - Center-based ABA therapy for children with autism, plus limited
 *     in-home and telehealth options
 *   - Multiple clinics across metro Atlanta and Georgia (Canton, Sugar
 *     Hill, Cumming, Duluth, Columbus)
 *   - Care delivered by BCBAs and RBTs; hires for BCBA, RBT, Clinical
 *     Director, and corporate roles
 *   - Runs a BCBA relocation program to recruit candidates to Georgia
 *
 * Source profile (Spec 287):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/apollobehaviorservices/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Apollo Behavior '`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 39 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Apollo Behavior ';
const ID_PREFIX = 'apollobehaviorservices-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'apollobehaviorservices', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.APOLLOBEHAVIORSERVICES,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ApollobehaviorservicesService implements IScraper {
  private readonly logger = new Logger(ApollobehaviorservicesService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Apollo Behavior ');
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
      this.logger.log(`Apollo Behavior : delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.APOLLOBEHAVIORSERVICES;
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

    this.logger.log(`Apollo Behavior : scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
