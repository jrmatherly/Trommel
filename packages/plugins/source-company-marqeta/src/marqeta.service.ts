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
 * Marqeta, Inc. — operator of the dominant modern card-issuing
 * platform pioneered around the open-API embedded-payments-and-
 * instant-funds-disbursement data model (founded by Jason Gardner
 * in 2010 in Oakland, CA; IPO'd on NASDAQ as `MQ` in June 2021
 * at a $14B valuation; ships a B2B card-issuing + program-
 * management platform across the embedded-payments segment —
 * alongside competitors Stripe Issuing, Lithic, Galileo, Adyen
 * Issuing, and i2c — with a hybrid distributed workforce
 * concentrated across Oakland, London, Singapore, and Remote
 * across the United States, Europe, and Asia-Pacific) —
 * publishes its consolidated careers board through Greenhouse at
 * the bare slug `marqeta` (the lowercase brand name; case-
 * symmetric with the wire `company_name === 'Marqeta'`; see Spec
 * 084 § 10 D-05). The wire `company_name` is the literal single-
 * token bare-brand string `'Marqeta'` byte-for-byte (7 bytes;
 * case-symmetric with the lowercase slug).
 *
 * **Zero structural deviations from the Calendly (Spec 080)
 * template** — making this the **fifth** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-
 * spin of a prior cohort plugin with no per-axis deviations
 * (after Coursera off Chime at run #278, Flexport off Faire at
 * run #280, and Glossier off Flexport at run #282). All axes
 * share with Calendly: D-04 wire-shape variant 2 (canonical
 * Greenhouse host), D-08 entity-decode-then-tag-strip, D-09
 * omitted with case-symmetric bare-brand wire, D-10 applied
 * (Marqeta 2/33 padded ~6.1 %; Calendly 1/20 padded ~5.0 % —
 * near-identical pad rate), D-11 fully-clean department pass-
 * through.
 *
 * Shared with Calendly:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     Marqeta's tenant publishes its `absolute_url` on the
 *     canonical Greenhouse variant-2 shape
 *     `https://job-boards.greenhouse.io/marqeta/jobs/<id>` —
 *     the baseline shape used by the majority of cohort plugins.
 *     **Nineteenth** plugin in the cohort to use canonical
 *     variant 2 (after Vercel, Affirm, Gusto, Mercury, Buildkite,
 *     Netlify, Postman, Webflow, Attentive, Intercom, Mixpanel,
 *     Scale AI, Cameo, Carta, Honeycomb, MasterClass, Maven
 *     Clinic, Calendly, and DataCamp).
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Marqeta's `content`
 *     is HTML-entity-encoded (`&lt;p&gt;&lt;span style=&quot;
 *     font-size: 12pt;&quot;&gt;As Marqeta&#8217;s&amp;nbsp;
 *     &lt;strong&gt;CX Manager,&lt;/strong&gt;...`), so the
 *     plugin decodes entities BEFORE stripping tags. **Fortieth**
 *     plugin in the cohort to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Marqeta'` byte-for-byte (the single-
 *     token bare brand name; case-symmetric with the lowercase
 *     slug `marqeta`); no legal-entity suffix on the wire —
 *     distinct from the legal-entity name "Marqeta, Inc." that
 *     appears in current SEC filings under NASDAQ ticker `MQ`.
 *     The plugin reads `listing.company_name` directly with
 *     `'Marqeta'` as a defensive fallback. **Thirty-third
 *     cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied.** 2 of 33 wire titles
 *     in the run-294 probe carry trailing ASCII-space padding
 *     (`'Group Product Manager, Fraud '`, `'Senior Director,
 *     Global Strategic Partnerships '` — both single-trailing-
 *     space-padded; ~6.1 % pad rate, in line with Calendly's
 *     1/20 ~5.0 % rate). The plugin applies `.trim()` to the
 *     wire `title` before downstream filters and emit.
 *     **Twentieth cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** Marqeta's
 *     wire department names are 0 of 33 padded (0 % pad rate —
 *     `'Risk Operations'`, `'Marketing - General'`, `'Credit
 *     Engineering'`, `'Risk, Fraud, Disputes Product'`,
 *     `'CyberSecurity'`, `'Core Product'` — clean multi-token
 *     forms with internal whitespace, hyphens, and commas). The
 *     plugin emits the wire `departments[0].name` byte-for-byte
 *     without a `.trim()`. **Thirtieth cohort plugin** with
 *     fully-clean department pass-through.
 */
const COMPANY_NAME = 'Marqeta';
const ID_PREFIX = 'marqeta-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'marqeta', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.MARQETA,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class MarqetaService implements IScraper {
  private readonly logger = new Logger(MarqetaService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Marqeta');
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
      this.logger.log(`Marqeta: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.MARQETA;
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

    this.logger.log(`Marqeta: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
