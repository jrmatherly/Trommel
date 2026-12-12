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
 * apiphani — Technology-enabled managed services for mission-critical SAP and tier-1 enterprise applications..
 *
 * apiphani is a technology-enabled IT managed services company focused
 * on running and supporting mission-critical, tier-1 enterprise
 * applications, with a particular specialization in SAP environments
 * (including SAP Basis, S/4HANA, BTP, and RISE with SAP). It combines
 * senior engineering teams with proprietary automation and
 * observability tooling (marketed as Deep Automation and the
 * Luumen/Aegis offerings) to provide monitoring, cloud migration,
 * security, and compliance support, frequently running SAP workloads
 * on AWS. The company serves regulated and enterprise clients and
 * operates internationally, with offices in Boston and Lisbon and
 * staff across multiple countries. Founded in 2018, it is privately
 * held.
 *
 * Sector: IT Services & Consulting (SAP Managed Services). HQ: Boston, MA, United States.
 *
 * Highlights:
 *   - Specializes in managed services for SAP environments (SAP Basis,
 *     S/4HANA, BTP, RISE with SAP) and other mission-critical
 *     applications
 *   - Uses proprietary automation and observability tooling (Deep
 *     Automation, Luumen, Aegis) alongside senior engineers
 *   - AWS and SAP certified partner; commonly runs and migrates SAP
 *     workloads to the cloud
 *   - Serves regulated-industry and enterprise clients, with dedicated
 *     regulated SAP application support
 *   - Internationally distributed with offices in Boston and Lisbon
 *     and remote staff across multiple countries
 *
 * Source profile (Spec 284):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/apiphani/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'apiphani'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 9 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'apiphani';
const ID_PREFIX = 'apiphani-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'apiphani', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.APIPHANI,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ApiphaniService implements IScraper {
  private readonly logger = new Logger(ApiphaniService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape apiphani');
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
      this.logger.log(`apiphani: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.APIPHANI;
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

    this.logger.log(`apiphani: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
