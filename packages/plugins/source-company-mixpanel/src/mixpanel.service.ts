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
 * Mixpanel Inc. — product-analytics platform vendor (operator of
 * Mixpanel Analytics, Cohorts, Insights, Boards, Signal, Data
 * Pipelines, and Lexicon) — publishes its consolidated careers board
 * through Greenhouse at the bare `mixpanel` slug (no asymmetry; see
 * Spec 062 § 10 D-05).
 *
 * Zero structural deviations from the Intercom (Spec 061) template —
 * Mixpanel is a near-pure Intercom twin:
 *
 *   - **D-04 — wire-shape variant 2.** Mixpanel's tenant publishes its
 *     `absolute_url` on the US-region permalink subdomain
 *     `https://job-boards.greenhouse.io/mixpanel/jobs/<id>` shape — the
 *     eleventh plugin in the cohort to use variant 2 (after Vercel,
 *     Affirm, Gusto, Mercury, Buildkite, Netlify, Postman, Webflow,
 *     Attentive, Intercom). The fallback `jobUrl` constructor mirrors
 *     this byte-for-byte.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.** Like
 *     every plugin from Klaviyo onwards, Mixpanel's `content` is
 *     HTML-entity-encoded (`&lt;p&gt;Mixpanel is the leading event-
 *     based product analytics platform...`), so the plugin decodes
 *     entities BEFORE stripping tags. Eighteenth plugin in the cohort
 *     to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted.** Wire `company_name === 'Mixpanel'`
 *     byte-for-byte (no legal-entity suffix); the plugin reads
 *     `listing.company_name` directly without a string-literal pin.
 *
 *   - **D-10 — wire-title `.trim()`.** A subset of Mixpanel wire titles
 *     carry trailing ASCII-space padding (1 of 9 titles in the
 *     run-272 probe — ~11.1 %, e.g. `'Account Manager '`). The plugin
 *     applies `.trim()` to the wire `title` before the empty-title
 *     skip check AND before the `searchTerm` filter AND before the
 *     `JobPostDto` emit, so the emitted `title` is the trimmed form.
 *     Seventh plugin in the cohort to apply a wire-title trim (after
 *     Brex `Spec 047 § 10 D-10`, Buildkite `Spec 050 § 10 D-10`,
 *     ZoomInfo `Spec 057 § 10 D-10`, Attentive `Spec 058 § 10 D-10`,
 *     Elastic `Spec 060 § 10 D-10`, and Intercom `Spec 061 § 10 D-10`).
 *
 *   - **D-11 — flat single-token department name pass-through.**
 *     Mixpanel's wire `departments[0].name` payload uses flat
 *     single-token department names (`'Sales'`, `'Engineering'`,
 *     `'Product'`, `'Marketing'`, `'Customer Success'`, etc.) — distinct
 *     from Elastic's compound `' - '`-separated regional-scoped format,
 *     ZoomInfo's numeric-code-prefix format, Toast's colon-separated
 *     nested-path format, and Chime's single-token format. The plugin
 *     emits the wire `departments[0].name` byte-for-byte.
 */
const COMPANY_NAME = 'Mixpanel';
const ID_PREFIX = 'mixpanel-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'mixpanel', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.MIXPANEL,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class MixpanelService implements IScraper {
  private readonly logger = new Logger(MixpanelService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Mixpanel');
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
      this.logger.log(`Mixpanel: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.MIXPANEL;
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

    this.logger.log(`Mixpanel: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
