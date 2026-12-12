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
 * Brex Inc. — fintech corporate-card / spend-management / business-
 * banking vendor — publishes its consolidated careers board through
 * Greenhouse at the bare `brex` slug (no asymmetry; see Spec 047 § 10
 * D-05).
 *
 * Two structural deviations from the Duolingo template (both isolated
 * to this file):
 *
 *  - Fallback `jobUrl` uses the apex marketing-site careers shape
 *    `https://www.brex.com/careers/<id>?gh_jid=<id>` — the **fifth**
 *    distinct wire-shape variant in the company-direct cohort, where
 *    the Greenhouse job id is embedded BOTH as a path segment AND as
 *    a `?gh_jid=<id>` query parameter on the apex `www.` domain
 *    (Spec 047 § 10 D-04).
 *  - Wire `title` is trimmed of leading/trailing whitespace before
 *    mapping to `JobPostDto`. Brex's tenant pads some titles with
 *    surrounding ASCII spaces (` Account Executive, E-Commerce ` was
 *    the wire shape on the first listing observed during the run #257
 *    probe). Other plugins in the cohort do not need this defence
 *    because their upstream wire payload does not pad titles, but the
 *    trim is a cheap forward-compatible safety pass that costs nothing
 *    if the upstream is already clean (Spec 047 § 10 D-09).
 *
 * Description cleanup is `stripHtmlTags(decodeHtmlEntities(content))`
 * — same pipeline Duolingo and Klaviyo use (Spec 047 § 10 D-08), because
 * Brex's `content` is HTML-entity-encoded (`&lt;p&gt;...`) rather than
 * raw HTML tags.
 */
const COMPANY_NAME = 'Brex';
const ID_PREFIX = 'brex-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'brex', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BREX,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BrexService implements IScraper {
  private readonly logger = new Logger(BrexService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Brex');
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
      this.logger.log(`Brex: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BREX;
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

    this.logger.log(`Brex: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
