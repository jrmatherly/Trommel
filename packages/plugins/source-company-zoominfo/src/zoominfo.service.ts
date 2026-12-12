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
 * ZoomInfo Technologies LLC — B2B go-to-market intelligence / sales-and-
 * marketing data platform vendor — publishes its consolidated careers
 * board through Greenhouse at the bare `zoominfo` slug (no asymmetry;
 * see Spec 057 § 10 D-05).
 *
 * Three structural deviations from the Toast (Spec 055) template:
 *
 *   1. **D-04 — variant 9 wire shape.** The fallback `jobUrl` shape is
 *      `https://www.zoominfo.com/careers?gh_jid=<id>` — the apex-www
 *      brand-domain marketing-site shape with `?gh_jid=<id>` query-
 *      param-only listing identification (no `<id>` in the path).
 *      Distinct from Toast's variant 8 sub-brand careers-subdomain
 *      `https://careers.toasttab.com/jobs?gh_jid=<id>`. ZoomInfo is the
 *      **first plugin in the cohort to use the apex-www brand-domain
 *      `?gh_jid=<id>` shape** (the apex-www subdomain on the corporate
 *      brand domain `zoominfo.com`).
 *
 *   2. **D-09 — brand-name trim of legal-entity suffix.** ZoomInfo's
 *      wire `company_name` is `'ZoomInfo Technologies LLC'` (the
 *      registered Delaware LLC name with the space-separated
 *      `Technologies LLC` suffix). The plugin pins the brand name
 *      `'ZoomInfo'` as a string literal so downstream consumers see the
 *      cosmetic brand rather than the legal-entity suffix. ZoomInfo is
 *      the **third plugin in the cohort to apply a brand-name trim**
 *      (after Affirm `Spec 044 § 10 D-06` `'Affirm, Inc.'` → `'Affirm'`
 *      and Gusto `Spec 048 § 10 D-09` `'Gusto, Inc.'` → `'Gusto'`) and
 *      the **first to clean a space-separated suffix** rather than a
 *      comma-separated one.
 *
 *   3. **D-10 — wire-title `.trim()`.** A subset of ZoomInfo wire
 *      titles carry trailing ASCII-space padding (5 of 82 titles in
 *      the run-267 probe — e.g. `'Account Manager, Enterprise Growth '`).
 *      The plugin applies `.trim()` to the wire `title` before the
 *      empty-title skip check AND before the `searchTerm` filter AND
 *      before the `JobPostDto` emit, so the emitted `title` is the
 *      trimmed form. Third plugin in the cohort to apply a wire-title
 *      trim (after Brex `Spec 047 § 10 D-10` and Buildkite `Spec 050 §
 *      10 D-10`).
 *
 * Description-cleanup pipeline `stripHtmlTags(decodeHtmlEntities(content))`
 * is identical to Toast's because ZoomInfo's `content` is also HTML-
 * entity-encoded (`&lt;div class=&quot;content-intro&quot;&gt;...`) —
 * confirmed via run #267's HTTP probe of the live API where the first
 * job's `content` starts with `&lt;div class=&quot;content-intro&quot;
 * &gt;&lt;p&gt;ZoomInfo is where careers accelerate.` (Spec 057 § 10
 * D-08). The wire payload also includes the named entities `&quot;`
 * (decodes to `"`) and `&rsquo;` (decodes to `'` U+2019) and the
 * numeric entity `&#39;` (decodes to apostrophe). This is the
 * **thirteenth** company-direct plugin in the cohort to use the
 * entity-decode-then-tag-strip description pipeline.
 *
 * Department pass-through preserves the numeric-code-prefixed format
 * ZoomInfo's tenant uses (e.g. `'801 Client Services - Support'`,
 * `'898 Corporate Engineering - G&A - Enterprise Technologies'`,
 * `'820 R&G - Account Managers'`) byte-for-byte (Spec 057 § 10 D-11) —
 * ZoomInfo is the first plugin in the cohort to ship a fixture with
 * numeric-code-prefixed department names.
 */
const COMPANY_NAME = 'ZoomInfo';
const ID_PREFIX = 'zoominfo-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'zoominfo', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ZOOMINFO,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ZoomInfoService implements IScraper {
  private readonly logger = new Logger(ZoomInfoService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape ZoomInfo');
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
      this.logger.log(`ZoomInfo: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ZOOMINFO;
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

    this.logger.log(`ZoomInfo: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
