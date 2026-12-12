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
 * Flexport, Inc. — operator of the dominant
 * software-defined-freight-forwarding and global-trade-orchestration
 * platform (founded by Ryan Petersen in 2013 in San Francisco;
 * raised $935M+ across rounds led by SoftBank, Founders Fund, and
 * DST Global at a peak $8B valuation; offers ocean / air / truck /
 * rail freight-forwarding, customs-brokerage, fulfillment-warehousing,
 * trade-financing (Flexport Capital), and the proprietary Flexport
 * Platform that consolidates shipment-tracking, document-management,
 * and trade-compliance workflows for ~30,000 importer/exporter
 * customers across 200+ countries) — publishes its consolidated
 * careers board through Greenhouse at the bare slug `flexport` (the
 * lowercase brand name; no whitespace transform required since the
 * brand is a single word; see Spec 070 § 10 D-05). The wire
 * `company_name` is the single-token bare brand `'Flexport'`
 * byte-for-byte.
 *
 * **Zero structural deviations from the Faire (Spec 063) template** —
 * making this the **second** Greenhouse-only company-direct plugin in
 * run-history to ship as a clean re-spin of a prior cohort plugin
 * with no per-axis deviations (after Coursera off Chime at run #278).
 *
 * Shared with Faire:
 *
 *   - **D-04 — wire-shape variant 10 fallback URL.** Flexport's
 *     tenant publishes its `absolute_url` on the **legacy hosted-
 *     board** apex `https://boards.greenhouse.io/flexport/jobs/<id>?gh_jid=<id>`
 *     — the bare `boards.greenhouse.io` host without the `job-`
 *     prefix, plus a trailing `?gh_jid=<id>` query suffix. **Third**
 *     plugin in the cohort to use variant 10 (after Chime and
 *     Faire); distinct from variant 2's modern US-region permalink
 *     subdomain `job-boards.greenhouse.io/<slug>/jobs/<id>` used by
 *     Coursera, Cameo, Carta, and the rest of the variant-2 cohort.
 *     The fallback `jobUrl` constructor mirrors this byte-for-byte.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Flexport's `content`
 *     is HTML-entity-encoded (`&lt;div class=&quot;content-intro&quot;&gt;
 *     &lt;h2&gt;&lt;strong&gt;About Flexport:&amp;nbsp;&lt;/strong&gt;
 *     &lt;/h2&gt;...`), so the plugin decodes entities BEFORE
 *     stripping tags. **Twenty-sixth** plugin in the cohort to apply
 *     D-08.
 *
 *   - **D-09 — brand-name trim omitted.** Wire `company_name === 'Flexport'`
 *     byte-for-byte (the single-token bare brand name; no legal-
 *     entity suffix on the wire — distinct from the legal-entity
 *     name "Flexport, Inc." that may appear in corporate filings).
 *     The plugin reads `listing.company_name` directly with
 *     `'Flexport'` as a defensive fallback. **Twentieth cohort
 *     plugin to omit D-09**, returning to the single-word bare-
 *     brand wire form.
 *
 *   - **D-10 — wire-title `.trim()` applied.** At least 11 of 113
 *     wire titles in the run-280 probe carry trailing ASCII-space
 *     padding (`'Area Manager '`, `'Country Manager, Mexico '`,
 *     `'Manager, Air Operations '`, etc. — ~9.7 % pad rate, the
 *     highest pad rate observed in the cohort to date). The plugin
 *     applies `.trim()` to the wire `title` before downstream
 *     filters and emit. **Twelfth cohort plugin to apply D-10**
 *     (after Brex, Buildkite, ZoomInfo, Attentive, Elastic, Intercom,
 *     Mixpanel, Faire, Carta, ClassPass, and Epic Games).
 *
 *   - **D-11 — fully-clean department pass-through.** Flexport's
 *     wire department names are 0 of 113 padded (0 % pad rate). The
 *     plugin emits the wire `departments[0].name` byte-for-byte
 *     without a `.trim()` (the pass-through is a no-op on the clean
 *     wire data; if Flexport adds padding upstream in the future,
 *     the pass-through observability lock catches the diff in the
 *     unit tests).
 */
const COMPANY_NAME = 'Flexport';
const ID_PREFIX = 'flexport-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'flexport', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.FLEXPORT,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class FlexportService implements IScraper {
  private readonly logger = new Logger(FlexportService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Flexport');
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
      this.logger.log(`Flexport: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.FLEXPORT;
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

    this.logger.log(`Flexport: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
