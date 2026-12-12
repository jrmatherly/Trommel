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
 * Alliance Defending Freedom — Christian conservative legal advocacy nonprofit litigating religious liberty and free speech cases.
 *
 * Alliance Defending Freedom (ADF) is a U.S.-based Christian
 * conservative legal advocacy organization and nonprofit law firm
 * focused on religious liberty, free speech, and related
 * constitutional litigation. It operates from Scottsdale, Arizona,
 * with additional offices including Lansdowne, Virginia, Washington
 * D.C., and Dallas, Texas. Beyond litigation, ADF runs supporting
 * programs such as the Blackstone Legal Fellowship
 * professional-development training and a membership/alliance network,
 * staffed by departments spanning Finance, Communications, Facilities,
 * and Strategic Initiatives.
 *
 * Sector: Legal advocacy / Nonprofit. HQ: Scottsdale, AZ, USA.
 *
 * Highlights:
 *   - Multi-office U.S. footprint: Scottsdale AZ (HQ), Lansdowne VA,
 *     Washington D.C., and Dallas TX
 *   - Runs the Blackstone program for legal professional development
 *     alongside its litigation work
 *   - Maintains a membership/alliance network via a Church and
 *     Ministry Alliance department
 *   - Functions as a nonprofit with internal Finance, Communications,
 *     Facilities, and Strategic Initiatives teams
 *
 * Source profile (Spec 235):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/alliancedefendingfreedom/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Alliance Defending Freedom'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 31 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Alliance Defending Freedom';
const ID_PREFIX = 'alliancedefendingfreedom-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'alliancedefendingfreedom', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ALLIANCEDEFENDINGFREEDOM,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AlliancedefendingfreedomService implements IScraper {
  private readonly logger = new Logger(AlliancedefendingfreedomService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Alliance Defending Freedom');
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
      this.logger.log(`Alliance Defending Freedom: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ALLIANCEDEFENDINGFREEDOM;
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

    this.logger.log(`Alliance Defending Freedom: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
