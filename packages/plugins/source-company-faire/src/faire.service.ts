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
 * Faire Wholesale, Inc. — B2B wholesale-marketplace platform vendor
 * (operator of Faire Marketplace, Faire Direct, Open With Faire, Faire
 * Insider, and Faire Logistics) — publishes its consolidated careers
 * board through Greenhouse at the bare `faire` slug (no asymmetry; see
 * Spec 063 § 10 D-05).
 *
 * Two structural deviations from the Chime (Spec 059) template:
 *
 *   1. **D-09 omitted.** Chime pinned `companyName === 'Chime'` as a
 *      string literal because its wire `company_name` carried the
 *      legal-entity suffix `'Chime Financial, Inc'`. Faire's wire
 *      `company_name` is `'Faire'` byte-for-byte (no legal-entity
 *      suffix on the wire — distinct from the legal-entity name
 *      "Faire Wholesale, Inc." that appears in SEC filings). The
 *      plugin reads `listing.company_name` directly with `'Faire'` as
 *      a defensive fallback. Thirteenth cohort plugin to omit D-09
 *      against a single-word bare-brand wire `company_name`.
 *
 *   2. **D-10 applied.** Chime's titles were all trim-clean. Faire's
 *      wire titles include 3 of 72 (~4.2 %) with trailing ASCII-space
 *      padding (`'Production Designer, Brand '`, `'Senior Product
 *      Marketing Manager - Faire Pay '`, `'Staff Product Designer,
 *      Discovery Experience '` — confirmed via run-273 probe). The
 *      plugin applies `.trim()` to the wire `title` before downstream
 *      filters and emit. Eighth cohort plugin to apply D-10 (after
 *      Brex `Spec 047 § 10 D-10`, Buildkite `Spec 050 § 10 D-10`,
 *      ZoomInfo `Spec 057 § 10 D-10`, Attentive `Spec 058 § 10 D-10`,
 *      Elastic `Spec 060 § 10 D-10`, Intercom `Spec 061 § 10 D-10`,
 *      and Mixpanel `Spec 062 § 10 D-10`).
 *
 * Shared with Chime:
 *
 *   - **D-04 — wire-shape variant 10 fallback URL.** Faire's tenant
 *     publishes its `absolute_url` on the **legacy hosted-board** apex
 *     `https://boards.greenhouse.io/faire/jobs/<id>?gh_jid=<id>` —
 *     the bare `boards.greenhouse.io` host without the `job-` prefix,
 *     plus a trailing `?gh_jid=<id>` query suffix. Second plugin in the
 *     cohort to use variant 10 (after Chime; distinct from variant 2's
 *     modern US-region permalink subdomain `job-boards.greenhouse.io/
 *     <slug>/jobs/<id>` used by Vercel, Affirm, Gusto, Mercury,
 *     Buildkite, Netlify, Postman, Webflow, Attentive, Intercom, and
 *     Mixpanel).
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Faire's `content` is
 *     HTML-entity-encoded (`&lt;div class=&quot;content-intro&quot;&gt;
 *     &lt;p&gt;&lt;strong&gt;About Faire&lt;/strong&gt;...`), so the
 *     plugin decodes entities BEFORE stripping tags. Nineteenth plugin
 *     in the cohort to apply D-08.
 *
 * Department pass-through preserves Faire's multi-word descriptive
 * department names (`'Customer Support Management'`, `'Engineering'`,
 * `'Product Design'`, `'Marketing'`, etc.) byte-for-byte (Spec 063 § 10
 * D-11) — partly distinct from Mixpanel's strict flat single-token
 * format and Chime's single-token format, but structurally permissive
 * of internal whitespace within a single department string.
 */
const COMPANY_NAME = 'Faire';
const ID_PREFIX = 'faire-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'faire', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.FAIRE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class FaireService implements IScraper {
  private readonly logger = new Logger(FaireService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Faire');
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
      this.logger.log(`Faire: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.FAIRE;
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

    this.logger.log(`Faire: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
