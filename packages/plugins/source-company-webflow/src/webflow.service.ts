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
 * Webflow, Inc. — AI-native Digital Experience Platform / visual website
 * builder vendor — publishes its consolidated careers board through
 * Greenhouse at the bare `webflow` slug (no asymmetry; see Spec 056 § 10
 * D-05).
 *
 * Zero structural deviations from the Postman (Spec 054) template.
 *
 * Description-cleanup pipeline `stripHtmlTags(decodeHtmlEntities(content))`
 * is identical to Postman's because Webflow's `content` is also HTML-
 * entity-encoded (`&lt;p&gt;...`) — confirmed via run #266's HTTP probe
 * of the live API where the first job's `content` starts with
 * `&lt;p&gt;At Webflow, we&rsquo;re building the world&rsquo;s leading
 * AI-native Digital Experience Platform` (Spec 056 § 10 D-08). The wire
 * payload also includes the named entity `&rsquo;` (which decodes to a
 * right single quotation mark U+2019).
 *
 * Fallback `jobUrl` shape (`job-boards.greenhouse.io/webflow/jobs/<id>`)
 * matches the wire `absolute_url` byte-for-byte — same as Vercel /
 * Affirm / Gusto / Mercury / Buildkite / Netlify / Postman (Spec 056 §
 * 10 D-04). This is the eighth plugin in the cohort to use variant 2
 * (the US-region permalink subdomain).
 *
 * Brand-name pin (`'Webflow'`) matches the wire `company_name`
 * byte-for-byte — same as Postman / Netlify / Mercury / Buildkite /
 * CircleCI / Ramp Network / Toast (Spec 056 § 10 D-09).
 *
 * Location pass-through preserves Webflow's semicolon-separated
 * multi-region remote-location format (e.g. `'CA Remote (BC & ON only);
 * U.K. / Ireland Remote; U.S. Remote'`) byte-for-byte (Spec 056 § 10
 * D-11) — Webflow is the first plugin in the cohort to ship a fixture
 * with semicolon-separated multi-region location names.
 */
const COMPANY_NAME = 'Webflow';
const ID_PREFIX = 'webflow-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'webflow', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.WEBFLOW,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class WebflowService implements IScraper {
  private readonly logger = new Logger(WebflowService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Webflow');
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
      this.logger.log(`Webflow: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.WEBFLOW;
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

    this.logger.log(`Webflow: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
