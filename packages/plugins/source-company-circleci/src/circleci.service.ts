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
 * Circle Internet Services, Inc. — continuous-integration-as-a-service /
 * hosted-Docker-CI vendor — publishes its consolidated careers board
 * through Greenhouse at the bare `circleci` slug (no asymmetry; see
 * Spec 051 § 10 D-05).
 *
 * One structural deviation from the Brex template, isolated to this
 * file:
 *
 *  - Fallback `jobUrl` mirrors the wire `absolute_url` shape
 *    `http://www.circleci.com/careers/jobs/<id>/?gh_jid=<id>` byte-for-
 *    byte — HTTP scheme (not HTTPS), with a `/careers/jobs/<id>/`
 *    path-with-trailing-slash before the query string. This is the
 *    seventh distinct wire-shape variant in the cohort and the first
 *    plugin to publish on the HTTP scheme. See Spec 051 § 10 D-04.
 *
 * Description-cleanup pipeline `stripHtmlTags(decodeHtmlEntities(content))`
 * is identical to Buildkite's because CircleCI's `content` is also HTML-
 * entity-encoded (`&lt;h3&gt;...&quot;...`) — confirmed via run #261's
 * HTTP probe of the live API where the first job's `content` starts
 * with `&lt;h3 data-start=&quot;545&quot; data-end=&quot;563&quot;&gt;
 * About the Role&lt;/h3&gt;` (Spec 051 § 10 D-08).
 *
 * Brand-name pin (`'CircleCI'`) matches the wire `company_name`
 * byte-for-byte — same as Mercury / Buildkite (Spec 051 § 10 D-09).
 */
const COMPANY_NAME = 'CircleCI';
const ID_PREFIX = 'circleci-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'circleci', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CIRCLECI,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class CircleCIService implements IScraper {
  private readonly logger = new Logger(CircleCIService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape CircleCI');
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
      this.logger.log(`CircleCI: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CIRCLECI;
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

    this.logger.log(`CircleCI: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
