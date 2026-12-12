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
 * Schwarzman Animal Medical Center — Nonprofit veterinary specialty hospital and teaching center in New York City..
 *
 * The Schwarzman Animal Medical Center (AMC), formerly the Animal
 * Medical Center, is a nonprofit veterinary hospital and teaching
 * hospital in New York City, founded in 1910. It provides emergency,
 * urgent, and specialty care across numerous clinical disciplines and
 * trains veterinarians through postgraduate education programs. The
 * organization was renamed following a major gift from Stephen and
 * Christine Schwarzman and operates from its Manhattan facility at 510
 * East 62nd Street.
 *
 * Sector: Veterinary healthcare. HQ: New York, NY, USA.
 *
 * Highlights:
 *   - Nonprofit veterinary hospital founded in 1910, based in
 *     Manhattan (510 East 62nd Street)
 *   - Operates as a veterinary teaching hospital with postgraduate
 *     clinical education programs
 *   - Offers multi-specialty care including dentistry and oral surgery
 *   - Hiring spans client services, care coordination, and
 *     clinical/veterinary support roles
 *   - Renamed Schwarzman Animal Medical Center following a major donor
 *     gift
 *
 * Source profile (Spec 269):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/animalmedicalcenter/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Schwarzman Animal Medical Center'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 40 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Schwarzman Animal Medical Center';
const ID_PREFIX = 'animalmedicalcenter-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'animalmedicalcenter', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ANIMALMEDICALCENTER,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AnimalmedicalcenterService implements IScraper {
  private readonly logger = new Logger(AnimalmedicalcenterService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Schwarzman Animal Medical Center');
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
      this.logger.log(`Schwarzman Animal Medical Center: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ANIMALMEDICALCENTER;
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

    this.logger.log(`Schwarzman Animal Medical Center: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
