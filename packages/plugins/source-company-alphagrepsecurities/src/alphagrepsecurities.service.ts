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
 * AlphaGrep Securities — Quantitative proprietary trading and market-making firm running low-latency strategies across global exchanges..
 *
 * AlphaGrep Securities is a quantitative proprietary trading and
 * investment firm founded in 2009 and headquartered in Mumbai, India.
 * It develops and executes algorithmic trading strategies and acts as
 * a market maker across multiple asset classes on exchanges worldwide,
 * with an emphasis on low-latency systems, mathematics, and
 * statistics. The firm employs engineers, computer scientists,
 * mathematicians, statisticians, and physicists across offices in
 * Asia, Europe, and the Americas. Open roles span quantitative
 * research and trading, core engineering, systems and network
 * infrastructure, risk, and operations.
 *
 * Sector: Quantitative Trading / Financial Services. HQ: Mumbai, India.
 *
 * Highlights:
 *   - Quantitative proprietary trading and market making across
 *     multiple asset classes and global exchanges
 *   - Founded in 2009; headquartered in Mumbai with additional offices
 *     in India, Asia, Europe, and the Americas
 *   - Heavy focus on low-latency systems, algorithmic strategies, and
 *     quantitative research
 *   - Hiring across quant research & trading, core engineering,
 *     systems & network, risk, and operations
 *   - Locations in the hiring data include Mumbai, Bengaluru,
 *     Ahmedabad, and Shanghai
 *
 * Source profile (Spec 242):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/alphagrepsecurities/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'AlphaGrep Securities'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 23 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'AlphaGrep Securities';
const ID_PREFIX = 'alphagrepsecurities-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'alphagrepsecurities', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ALPHAGREPSECURITIES,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AlphagrepsecuritiesService implements IScraper {
  private readonly logger = new Logger(AlphagrepsecuritiesService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape AlphaGrep Securities');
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
      this.logger.log(`AlphaGrep Securities: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ALPHAGREPSECURITIES;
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

    this.logger.log(`AlphaGrep Securities: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
