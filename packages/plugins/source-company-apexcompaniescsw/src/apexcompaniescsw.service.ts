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
 * Apex Companies - CSW — Stormwater inspection, maintenance, erosion control, and environmental compliance services..
 *
 * Apex Companies is a national environmental, water, and compliance
 * services firm; this "CSW" unit covers its stormwater operations,
 * largely built around Storm Water Inspection & Maintenance Services
 * (SWIMS), a California-based provider Apex acquired. The group
 * performs stormwater inspection and maintenance, erosion control,
 * dewatering, and related construction and regulatory compliance work.
 * Hiring spans field and operational roles such as response managers,
 * foremen, and laborer/technician/driver positions across departments
 * tied to its CSW and SWIMS lines.
 *
 * Sector: Environmental and stormwater compliance services. HQ: Rockville, MD, USA.
 *
 * Highlights:
 *   - Stormwater inspection, maintenance, and compliance operations
 *     under the CSW/SWIMS unit
 *   - Field trades including erosion control foremen and
 *     laborer/technician/driver roles
 *   - Emergency stormwater response and repair capabilities
 *   - Operates across CA (Livermore, Jurupa Valley, San Juan
 *     Capistrano), KS (Wichita), and AZ (Phoenix), plus remote roles
 *   - SWIMS line acquired by Apex to extend its national stormwater
 *     platform
 *
 * Source profile (Spec 282):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/apexcompaniescsw/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Apex Companies - CSW'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 46 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Apex Companies - CSW';
const ID_PREFIX = 'apexcompaniescsw-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'apexcompaniescsw', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.APEXCOMPANIESCSW,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ApexcompaniescswService implements IScraper {
  private readonly logger = new Logger(ApexcompaniescswService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Apex Companies - CSW');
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
      this.logger.log(`Apex Companies - CSW: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.APEXCOMPANIESCSW;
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

    this.logger.log(`Apex Companies - CSW: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
