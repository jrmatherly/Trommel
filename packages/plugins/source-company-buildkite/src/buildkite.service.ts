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
 * Buildkite Pty Ltd — CI/CD pipeline + test-execution +
 * distributed-build-orchestration vendor — publishes its consolidated
 * careers board through Greenhouse at the bare `buildkite` slug (no
 * asymmetry; see Spec 050 § 10 D-05).
 *
 * One structural deviation from the Mercury template, isolated to this
 * file:
 *
 *  - The wire `title` is `.trim()`ed before mapping to handle the
 *    trailing-space padding observed on a subset of Buildkite roles
 *    (e.g. `'Staff Engineer - Compute & Agents '`, `'Staff GTM Engineer '`,
 *    `'Technical Account Manager '`). Same approach Brex (Spec 047)
 *    introduced for its tenant — Buildkite is the second plugin in the
 *    cohort to apply the trim. See Spec 050 § 10 D-10.
 *
 * Description-cleanup pipeline `stripHtmlTags(decodeHtmlEntities(content))`
 * is identical to Mercury's because Buildkite's `content` is also HTML-
 * entity-encoded (`&lt;p&gt;...`) — confirmed via run #260's HTTP probe
 * of the live API where the first job's `content` starts with
 * `&lt;p&gt;At Buildkite, our mission is to unblock every developer on
 * the planet…` (Spec 050 § 10 D-08).
 *
 * Fallback `jobUrl` shape (`job-boards.greenhouse.io/buildkite/jobs/<id>`)
 * matches the wire `absolute_url` byte-for-byte — same as Vercel /
 * Affirm / Gusto / Mercury (Spec 050 § 10 D-04).
 *
 * Brand-name pin (`'Buildkite'`) matches the wire `company_name`
 * byte-for-byte — same as Mercury (Spec 050 § 10 D-09).
 */
const COMPANY_NAME = 'Buildkite';
const ID_PREFIX = 'buildkite-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'buildkite', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BUILDKITE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BuildkiteService implements IScraper {
  private readonly logger = new Logger(BuildkiteService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Buildkite');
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
      this.logger.log(`Buildkite: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BUILDKITE;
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

    this.logger.log(`Buildkite: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
