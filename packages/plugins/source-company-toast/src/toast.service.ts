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
 * Toast, Inc. — restaurant point-of-sale and management platform vendor —
 * publishes its consolidated careers board through Greenhouse at the bare
 * `toast` slug (no asymmetry; see Spec 055 § 10 D-05).
 *
 * One structural deviation from the Postman (Spec 054) template: the
 * fallback `jobUrl` shape uses variant 8 (the careers-subdomain on a
 * sub-brand product domain `careers.toasttab.com/jobs?gh_jid=<id>`)
 * rather than variant 2 (`job-boards.greenhouse.io/<slug>/jobs/<id>`).
 * Toast is the **first plugin in the cohort to use a sub-brand product
 * domain** (`toasttab.com`) rather than a slug-name brand domain
 * (`toast.com`) — the operating product domain pre-dates the corporate-
 * brand consolidation onto `toast.com`.
 *
 * Description-cleanup pipeline `stripHtmlTags(decodeHtmlEntities(content))`
 * is identical to Postman's because Toast's `content` is also HTML-
 * entity-encoded (`&lt;p&gt;...`) — confirmed via run #265's HTTP probe
 * of the live API where the first job's `content` starts with
 * `&lt;p&gt;Our mission is to empower the global restaurant community...`
 * (Spec 055 § 10 D-08). The wire payload also includes the named entity
 * `&amp;nbsp;` (which decodes to a non-breaking space U+00A0) and the
 * numeric entity `&#39;` (which decodes to an apostrophe).
 *
 * Brand-name pin (`'Toast'`) matches the wire `company_name`
 * byte-for-byte — same as Postman / Netlify / Mercury / Buildkite /
 * CircleCI / Ramp Network (Spec 055 § 10 D-09).
 *
 * Department pass-through preserves the colon-separated nested-path
 * format Toast's tenant uses (e.g. `'Sales : International : Horizon 2'`,
 * `'R & D : Engineering : Retail'`) byte-for-byte (Spec 055 § 10 D-11) —
 * Toast is the first plugin in the cohort to ship a fixture with
 * colon-separated nested-path department names.
 */
const COMPANY_NAME = 'Toast';
const ID_PREFIX = 'toast-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'toast', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.TOAST,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ToastService implements IScraper {
  private readonly logger = new Logger(ToastService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Toast');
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
      this.logger.log(`Toast: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.TOAST;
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

    this.logger.log(`Toast: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
