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
 * Chime Financial, Inc. — US neobank / challenger-bank / consumer-fintech
 * vendor — publishes its consolidated careers board through Greenhouse
 * at the bare `chime` slug (no asymmetry; see Spec 059 § 10 D-05).
 *
 * Two structural deviations from the Attentive (Spec 058) template:
 *
 *   1. **D-04 — wire-shape variant 10 fallback URL.** Chime's tenant
 *      publishes its `absolute_url` on the **legacy hosted-board** apex
 *      `https://boards.greenhouse.io/chime/jobs/<id>?gh_jid=<id>` — the
 *      bare `boards.greenhouse.io` host without the `job-` prefix, plus
 *      a trailing `?gh_jid=<id>` query suffix. First plugin in the
 *      cohort to use variant 10 (distinct from variant 2's modern
 *      US-region permalink subdomain `job-boards.greenhouse.io/<slug>/
 *      jobs/<id>` used by Vercel, Affirm, Gusto, Mercury, Buildkite,
 *      Netlify, Postman, Webflow, and Attentive).
 *
 *   2. **D-09 — brand-name trim string-literal pin.** Chime's wire
 *      `company_name` carries the legal-entity suffix
 *      `'Chime Financial, Inc'` (note: no trailing `.` after `Inc`,
 *      unlike Affirm's `'Affirm, Inc.'` form). The plugin pins
 *      `companyName === 'Chime'` as a string literal in the JobPostDto
 *      mapping rather than reading `listing.company_name` directly.
 *      Fourth plugin in the cohort to apply a brand-name trim D-09
 *      (after Affirm `Spec 044 § 10 D-09`, Gusto `Spec 048 § 10 D-09`,
 *      and ZoomInfo `Spec 057 § 10 D-09`); the **second** to clean a
 *      comma-separated suffix (after Affirm) and the **first** to clean
 *      a comma-separated suffix where the legal-entity token (`'Inc'`)
 *      carries no trailing period.
 *
 * Description-cleanup pipeline `stripHtmlTags(decodeHtmlEntities(content))`
 * is identical to Attentive's because Chime's `content` is also HTML-
 * entity-encoded (`&lt;h2&gt;&lt;span style=&quot;font-family:
 * helvetica, arial, sans-serif;&quot;&gt;&lt;strong&gt;About the
 * role&lt;/strong&gt;...`) — confirmed via run #269's HTTP probe of
 * the live API where 72 of 72 wire jobs carry HTML entities and 0 of
 * 72 carry raw HTML tags (Spec 059 § 10 D-08). This is the **fifteenth**
 * company-direct plugin in the cohort to use the
 * entity-decode-then-tag-strip description pipeline.
 *
 * Department pass-through preserves Chime's flat single-token
 * department names (`'Accounting'`, `'Engineering'`, `'Finance'`,
 * `'Enterprise S&M'` — including the literal `&` byte in `'Enterprise
 * S&M'` which flows through the wire as a literal `&` byte rather than
 * the entity-encoded `&amp;`) byte-for-byte (Spec 059 § 10 D-11).
 *
 * Wire `title` is **not** trimmed (D-10 omitted) — all 72 wire titles
 * in the run-269 probe were already trim-clean. First cohort plugin
 * since Webflow (Spec 056) to omit D-10.
 */
const COMPANY_NAME = 'Chime';
const ID_PREFIX = 'chime-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'chime', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CHIME,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ChimeService implements IScraper {
  private readonly logger = new Logger(ChimeService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Chime');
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
      this.logger.log(`Chime: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CHIME;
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

    this.logger.log(`Chime: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
