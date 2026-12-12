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
 * Adaptive Financial Consulting — Custom trading technology and consulting for capital markets participants.
 *
 * Adaptive Financial Consulting (trading as Adaptive) is a
 * London-headquartered technology firm that designs and builds custom
 * trading systems for capital markets participants such as banks,
 * brokers, exchanges, and fintech companies. Its work spans bespoke
 * front-office development, cloud migration, and architecture
 * modernization, and it also runs a managed "Operate" service for the
 * ongoing operation of trading platforms. The company maintains
 * offices across Europe, North America, and Asia, including London and
 * Manila, and hires across consulting, operations, and IT functions.
 *
 * Sector: Fintech. HQ: London, United Kingdom.
 *
 * Highlights:
 *   - Builds bespoke front-office trading systems for capital markets
 *     clients (banks, brokers, exchanges, fintechs)
 *   - Offers consulting, cloud migration, and architecture
 *     modernization services
 *   - Runs a managed 'Operate' service for running trading platforms,
 *     supporting 24/7 operations
 *   - Operates across multiple regions, with offices including London
 *     (UK) and Manila (Philippines)
 *   - Hiring observed across Consulting, Operate, and IT departments
 *
 * Source profile (Spec 188):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/adaptivefinancialconsulting/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Adaptive Financial Consulting'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 10 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Adaptive Financial Consulting';
const ID_PREFIX = 'adaptivefinancialconsulting-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'adaptivefinancialconsulting', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ADAPTIVEFINANCIALCONSULTING,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AdaptivefinancialconsultingService implements IScraper {
  private readonly logger = new Logger(AdaptivefinancialconsultingService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Adaptive Financial Consulting');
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
      this.logger.log(`Adaptive Financial Consulting: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ADAPTIVEFINANCIALCONSULTING;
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

    this.logger.log(`Adaptive Financial Consulting: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
