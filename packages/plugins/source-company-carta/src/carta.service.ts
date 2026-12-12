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
 * Carta, Inc. — cap-table-and-equity-management platform vendor
 * (operator of Carta Cap Table, Carta Fund Administration, Carta
 * Equity Plans, Carta Liquidity, Carta Total Comp, Carta X Tax, and
 * Carta Market Insights) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `carta` (the lowercase brand
 * name; no whitespace transform required since the brand is a single
 * word; see Spec 066 § 10 D-05). The wire `company_name` is the
 * single-token bare brand `'Carta'` byte-for-byte.
 *
 * Two structural deviations from the Cameo (Spec 065) template:
 *
 *   1. **D-10 applied.** Cameo's wire titles are 0 of 3 padded (zero
 *      pad rate). Carta carries at least 1 of 10 wire titles with a
 *      trailing ASCII-space pad byte (`'Business Development Manager,
 *      Private Equity '` — confirmed via run-276 WebFetch probe; the
 *      other 9 are clean — ~10 % pad rate). The plugin applies
 *      `.trim()` to the wire `title` before downstream filters and
 *      emit. Ninth cohort plugin to apply D-10 (after Brex `Spec 047
 *      § 10 D-10`, Buildkite `Spec 050 § 10 D-10`, ZoomInfo `Spec 057
 *      § 10 D-10`, Attentive `Spec 058 § 10 D-10`, Elastic `Spec 060
 *      § 10 D-10`, Intercom `Spec 061 § 10 D-10`, Mixpanel `Spec 062
 *      § 10 D-10`, and Faire `Spec 063 § 10 D-10`).
 *
 *   2. **D-11 fully-clean.** Cameo's wire department names carry 1 of
 *      3 with a trailing pad byte (~33.3 %). Carta's wire department
 *      names are 0 of 10 padded (0 %). The plugin still emits the
 *      wire `departments[0].name` byte-for-byte without a `.trim()`
 *      (the pass-through is a no-op on the clean wire data; if Carta
 *      adds padding upstream in the future, the pass-through
 *      observability lock catches the diff in the unit tests).
 *
 * Shared with Cameo:
 *
 *   - **D-04 — wire-shape variant 2.** Carta's tenant publishes its
 *     `absolute_url` on the modern US-region permalink subdomain
 *     `https://job-boards.greenhouse.io/carta/jobs/<id>` shape — the
 *     **fourteenth** plugin in the cohort to use variant 2 (after
 *     Vercel, Affirm, Gusto, Mercury, Buildkite, Netlify, Postman,
 *     Webflow, Attentive, Intercom, Mixpanel, Scale AI, and Cameo).
 *     The fallback `jobUrl` constructor mirrors this byte-for-byte.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Carta's `content` is
 *     HTML-entity-encoded (`&lt;div class=&quot;content-intro&quot;&gt;
 *     &lt;p&gt;&lt;strong&gt;About Carta&lt;/strong&gt;...`), so the
 *     plugin decodes entities BEFORE stripping tags. **Twenty-second**
 *     plugin in the cohort to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted.** Wire `company_name === 'Carta'`
 *     byte-for-byte (the single-token bare brand name; no legal-
 *     entity suffix); the plugin reads `listing.company_name`
 *     directly with `'Carta'` as a defensive fallback. **Sixteenth
 *     cohort plugin to omit D-09**, returning to the single-word
 *     bare-brand wire form.
 */
const COMPANY_NAME = 'Carta';
const ID_PREFIX = 'carta-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'carta', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CARTA,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class CartaService implements IScraper {
  private readonly logger = new Logger(CartaService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Carta');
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
      this.logger.log(`Carta: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CARTA;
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

    this.logger.log(`Carta: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
