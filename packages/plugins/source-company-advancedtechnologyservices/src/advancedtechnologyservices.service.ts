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
 * Advanced Technology Services — Outsourced industrial equipment maintenance and MRO services for manufacturers.
 *
 * Advanced Technology Services (ATS), founded in 1985 and
 * headquartered in Peoria, Illinois, provides outsourced industrial
 * maintenance, MRO (maintenance, repair, and operations) parts
 * services, and related IT solutions for manufacturers. The company
 * places skilled technicians on-site at customer facilities across
 * industries such as automotive, aerospace, heavy equipment, and
 * consumer packaged goods. It operates internationally, with locations
 * in the United States and Mexico, and hires for maintenance and
 * site-operations roles such as maintenance technicians, pipefitters,
 * and warehouse staff.
 *
 * Sector: Industrial Services / Manufacturing Maintenance. HQ: Peoria, Illinois, United States.
 *
 * Highlights:
 *   - Founded in 1985; headquartered in Peoria, Illinois
 *   - Provides outsourced industrial maintenance, MRO parts services,
 *     and IT solutions
 *   - Operates across maintenance and site-operations functions at
 *     customer facilities
 *   - Hires across the US and Mexico (e.g., Mossville, Illinois and
 *     Queretaro, Mexico)
 *   - Sample roles include maintenance technicians, building
 *     mechanics/pipefitters, and warehouse staff
 *
 * Source profile (Spec 193):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/advancedtechnologyservices/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Advanced Technology Services'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 106 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Advanced Technology Services';
const ID_PREFIX = 'advancedtechnologyservices-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'advancedtechnologyservices', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ADVANCEDTECHNOLOGYSERVICES,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AdvancedtechnologyservicesService implements IScraper {
  private readonly logger = new Logger(AdvancedtechnologyservicesService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Advanced Technology Services');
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
      this.logger.log(`Advanced Technology Services: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ADVANCEDTECHNOLOGYSERVICES;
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

    this.logger.log(`Advanced Technology Services: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
