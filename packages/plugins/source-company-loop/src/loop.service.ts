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
 * Loop — AI data platform for global supply chain and freight.
 *
 * Loop is an AI-native data platform for the global supply chain,
 * using custom logistics-trained models to extract, normalize, and
 * link messy transportation data from PDFs, emails, EDI feeds, and
 * legacy systems into a single source of truth. The platform automates
 * freight audits, payments, and exception handling for shippers and
 * enterprise customers. Founded by former Uber Freight team members,
 * Loop is headquartered in San Francisco.
 *
 * Sector: Logistics AI / Freight audit & payment. HQ: San Francisco, CA.
 *
 * Highlights:
 *   - Built DUX, a proprietary logistics foundation model trained on
 *     millions of documents to power document extraction and over 99%
 *     touchless automation
 *   - Offers freight audit and payment, exception management agents,
 *     and an analytics layer (Loop Intelligence) for transportation
 *     spend visibility
 *   - Raised a $95M Series C led by Valor Equity Partners, with
 *     backing from 8VC, Founders Fund, Index Ventures, and J.P. Morgan
 *     Growth Equity Partners
 *
 * Source profile (Spec 628):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/loop/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Loop'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 10 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Loop';
const ID_PREFIX = 'loop-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'loop', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.LOOP,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class LoopService implements IScraper {
  private readonly logger = new Logger(LoopService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Loop');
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
      this.logger.log(`Loop: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.LOOP;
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

    this.logger.log(`Loop: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
