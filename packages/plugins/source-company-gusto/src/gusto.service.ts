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
 * Gusto, Inc. — small-business payroll / benefits / HR-platform vendor —
 * publishes its consolidated careers board through Greenhouse at the
 * bare `gusto` slug (no asymmetry; see Spec 048 § 10 D-05).
 *
 * Two structural deviations from the Affirm template (both isolated
 * to this file):
 *
 *  - Description cleanup runs `stripHtmlTags(decodeHtmlEntities(content))`
 *    rather than the bare `stripHtmlTags(content)` form Affirm uses,
 *    because Gusto's `content` is HTML-entity-encoded (`&lt;p&gt;...`)
 *    rather than raw HTML tags. Confirmed via run #258's HTTP probe of
 *    the live API where the first job's `content` starts with
 *    `&lt;div class=&quot;content-intro&quot;&gt;…` (Spec 048 § 10
 *    D-08). This is the **fourth** company-direct plugin to use the
 *    entity-decode-then-tag-strip pipeline (after Klaviyo, Duolingo,
 *    and Brex), and the **first** to combine that pipeline with the
 *    new `job-boards.greenhouse.io` permalink-subdomain wire-shape
 *    variant.
 *  - Emit the cleaned brand name `'Gusto'` rather than the wire
 *    `company_name` value `'Gusto, Inc.'`. Same approach Affirm
 *    uses for its `Affirm Holdings, Inc.` wire `company_name`
 *    (Spec 048 § 10 D-09).
 *
 * Fallback `jobUrl` shape (`job-boards.greenhouse.io/gusto/jobs/<id>`)
 * matches the wire `absolute_url` byte-for-byte, same as Vercel /
 * Affirm (Spec 048 § 10 D-04).
 */
const COMPANY_NAME = 'Gusto';
const ID_PREFIX = 'gusto-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'gusto', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.GUSTO,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class GustoService implements IScraper {
  private readonly logger = new Logger(GustoService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Gusto');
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
      this.logger.log(`Gusto: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.GUSTO;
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

    this.logger.log(`Gusto: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
