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
 * AGE Solutions — Technology and professional services firm supporting U.S. government, defense, and intelligence programs..
 *
 * AGE Solutions LLC is a technology and professional services company
 * serving U.S. government, defense, and intelligence customers. Its
 * work spans network engineering, cloud computing, cybersecurity, and
 * enterprise audiovisual and video teleconferencing (AV/VTC) systems
 * delivered under federal contracts. Open roles for AV engineers,
 * cable technicians, and related field staff are concentrated at
 * military and government sites in the Washington, DC metro area and
 * around the country, where positions are often contingent on contract
 * award and government clearance.
 *
 * Sector: Government IT and professional services. HQ: Alexandria, VA, USA.
 *
 * Highlights:
 *   - Serves U.S. government, defense, and intelligence sector
 *     customers under federal contracts
 *   - Roles include AV/VTC engineers, AV engineers, and cable
 *     technicians within a Programs department
 *   - Hiring locations cluster around DC-area defense and intelligence
 *     sites: Fort Belvoir VA, Ft. Meade MD, Arlington VA, Washington
 *     DC, Alexandria VA, plus San Diego CA
 *   - Capabilities span network engineering, cloud computing,
 *     cybersecurity, and enterprise audiovisual/VTC systems
 *   - Many postings are clearance- and contract-award contingent,
 *     typical of federal government contracting
 *
 * Source profile (Spec 206):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/agecareers/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'AGE Solutions'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 61 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'AGE Solutions';
const ID_PREFIX = 'agecareers-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'agecareers', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.AGECAREERS,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AgecareersService implements IScraper {
  private readonly logger = new Logger(AgecareersService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape AGE Solutions');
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
      this.logger.log(`AGE Solutions: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.AGECAREERS;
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

    this.logger.log(`AGE Solutions: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
