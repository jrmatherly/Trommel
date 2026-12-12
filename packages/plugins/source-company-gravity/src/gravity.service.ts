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
 * Gravity R&D — Gravity R&D builds AI-powered recommendation and personalization technology that delivers personalized product, content, and ad recommendations for retail, e-commerce, and digital media..
 *
 * Gravity R&D is a Budapest-headquartered software vendor specializing
 * in recommender systems and personalization, founded in 2007 by
 * members of the engineering team that tied for first in the Netflix
 * Prize recommendation competition. Its core product is the Yusp
 * recommendation engine, which uses proprietary deep-learning
 * algorithms over contextual and first-party data to power
 * personalized recommendations and dynamic ads for retail, e-commerce,
 * and digital media customers. The company also has an office in Győr,
 * Hungary and a subsidiary in Japan, and was acquired in 2022 to
 * become an R&D hub for its parent. (This entry describes the
 * Greenhouse board "gravity" / board name "Gravity," whose
 * Budapest-based roles such as "Senior Business Analyst (Dynamic Ads)"
 * and "Junior Software Engineer" match Gravity R&D.)
 *
 * Sector: AdTech / Recommendation & Personalization Software. HQ: Budapest, Hungary.
 *
 * Highlights:
 *   - Founded in 2007 in Budapest by members of the team that tied for
 *     first in the Netflix Prize recommendation competition
 *   - Core product is the Yusp recommendation engine, built on
 *     proprietary deep-learning algorithms
 *   - Powers personalized recommendations and dynamic ads for retail,
 *     e-commerce, and digital media clients
 *   - Serves customers in 20+ countries, delivering tens of billions
 *     of recommendations per month
 *   - Headquartered in Budapest with an office in Győr, Hungary and a
 *     subsidiary in Japan; acquired by Taboola in 2022
 *
 * Source profile (Spec 794):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/gravity/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Gravity R&D'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 4 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Gravity R&D';
const ID_PREFIX = 'gravity-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'gravity', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.GRAVITY_R_D,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class GravityRDService implements IScraper {
  private readonly logger = new Logger(GravityRDService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Gravity R&D');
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
      this.logger.log(`Gravity R&D: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.GRAVITY_R_D;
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

    this.logger.log(`Gravity R&D: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
