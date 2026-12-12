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
 * Netlify, Inc. — edge-deployed Jamstack hosting + serverless-functions
 * vendor — publishes its consolidated careers board through Greenhouse at
 * the bare `netlify` slug (no asymmetry; see Spec 053 § 10 D-05).
 *
 * Zero structural deviations from the Buildkite (Spec 050) template.
 *
 * Description-cleanup pipeline `stripHtmlTags(decodeHtmlEntities(content))`
 * is identical to Buildkite's because Netlify's `content` is also HTML-
 * entity-encoded (`&lt;p&gt;...`) — confirmed via run #263's HTTP probe
 * of the live API where the first job's `content` starts with
 * `&lt;p&gt;&lt;strong&gt;About the Team:&lt;/strong&gt;&lt;/p&gt;`
 * (Spec 053 § 10 D-08). The wire payload also includes the named entity
 * `&amp;nbsp;` (which decodes to a non-breaking space U+00A0) and the
 * numeric entity `&#39;` (which decodes to an apostrophe).
 *
 * Fallback `jobUrl` shape (`job-boards.greenhouse.io/netlify/jobs/<id>`)
 * matches the wire `absolute_url` byte-for-byte — same as Vercel /
 * Affirm / Gusto / Mercury / Buildkite (Spec 053 § 10 D-04). This is the
 * sixth plugin in the cohort to use variant 2 (the US-region permalink
 * subdomain).
 *
 * Brand-name pin (`'Netlify'`) matches the wire `company_name`
 * byte-for-byte — same as Mercury / Buildkite / CircleCI / Ramp Network
 * (Spec 053 § 10 D-09).
 *
 * Department-name pass-through preserves literal ASCII ampersands like
 * `R&D` and `G&A` byte-for-byte (Spec 053 § 10 D-11) — Netlify is the
 * first plugin in the cohort to ship a fixture with an ampersand-bearing
 * department name.
 */
const COMPANY_NAME = 'Netlify';
const ID_PREFIX = 'netlify-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'netlify', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.NETLIFY,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class NetlifyService implements IScraper {
  private readonly logger = new Logger(NetlifyService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Netlify');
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
      this.logger.log(`Netlify: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.NETLIFY;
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

    this.logger.log(`Netlify: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
