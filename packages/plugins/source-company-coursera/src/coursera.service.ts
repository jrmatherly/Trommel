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
 * Coursera, Inc. — operator of the dominant massive-open-online-course
 * (MOOC) platform (founded by Andrew Ng and Daphne Koller in 2012 in
 * Mountain View, California; publicly traded on NYSE under ticker
 * `COUR` since the 2021 IPO; 205M+ registered learners as of March
 * 2026; partners with 375+ leading universities and industry partners
 * including Stanford, Yale, Google, IBM, and Meta) — publishes its
 * consolidated careers board through Greenhouse at the bare slug
 * `coursera` (the lowercase brand name; no whitespace transform
 * required since the brand is a single word; see Spec 068 § 10 D-05).
 * The wire `company_name` is the single-token bare brand `'Coursera'`
 * byte-for-byte.
 *
 * **Zero structural deviations from the Chime (Spec 059) template** —
 * making this the **first** Greenhouse-only company-direct plugin in
 * run-history to ship as a clean re-spin of a prior cohort plugin
 * with no per-axis deviations.
 *
 * Shared with Chime:
 *
 *   - **D-04 — wire-shape variant 2.** Coursera's tenant publishes its
 *     `absolute_url` on the modern US-region permalink subdomain
 *     `https://job-boards.greenhouse.io/coursera/jobs/<id>` shape —
 *     the **fourteenth** plugin in the cohort to use variant 2 (after
 *     Vercel, Affirm, Gusto, Mercury, Buildkite, Netlify, Postman,
 *     Webflow, Attentive, Intercom, Mixpanel, Scale AI, Cameo, and
 *     Carta). The fallback `jobUrl` constructor mirrors this
 *     byte-for-byte.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Coursera's `content`
 *     is HTML-entity-encoded (`&lt;div class=&quot;content-intro&quot;&gt;
 *     &lt;p&gt;&lt;strong&gt;About Coursera&lt;/strong&gt;&lt;/p&gt;
 *     &lt;p&gt;Coursera was launched in 2012 by Andrew Ng and Daphne
 *     Koller...`), so the plugin decodes entities BEFORE stripping
 *     tags. **Twenty-fourth** plugin in the cohort to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted.** Wire `company_name === 'Coursera'`
 *     byte-for-byte (the single-token bare brand name; no legal-
 *     entity suffix on the wire — distinct from the legal-entity
 *     name "Coursera, Inc." that may appear in older SEC filings or
 *     the NYSE ticker `COUR`); the plugin reads
 *     `listing.company_name` directly with `'Coursera'` as a
 *     defensive fallback. **Eighteenth cohort plugin to omit D-09**,
 *     returning to the single-word bare-brand wire form.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 8 wire titles in
 *     the run-278 probe carry trailing ASCII-space padding
 *     (`'Chief of Staff - CTO'`, `'Content Ingestion & Transformation
 *     Specialist'`, `'Degree Program Operations Specialist (NCR
 *     Region)'`, `'Degrees Success Manager'`, `'Director, Global
 *     Benefits'`, `'Senior Product Marketing Manager'`, `'Stock
 *     Compensation Accountant'`, `'VP, Corporate Development'`).
 *     The plugin emits `listing.title` byte-for-byte without a
 *     `.trim()`. **Sixth cohort plugin to omit D-10** —
 *     structurally analogous to Chime (Spec 059 § 10 D-10), Scale
 *     AI (Spec 064 § 10 D-10), Cameo (Spec 065 § 10 D-10), and
 *     Webflow (Spec 056). Distinct from the trim-applied cohort:
 *     Brex, Buildkite, ZoomInfo, Attentive, Elastic, Intercom,
 *     Mixpanel, Faire, Carta, and ClassPass.
 *
 *   - **D-11 — fully-clean department pass-through.** Coursera's
 *     wire department names are 0 of 8 padded (0 % pad rate). The
 *     plugin emits the wire `departments[0].name` byte-for-byte
 *     without a `.trim()` (the pass-through is a no-op on the clean
 *     wire data; if Coursera adds padding upstream in the future,
 *     the pass-through observability lock catches the diff in the
 *     unit tests).
 */
const COMPANY_NAME = 'Coursera';
const ID_PREFIX = 'coursera-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'coursera', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.COURSERA,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class CourseraService implements IScraper {
  private readonly logger = new Logger(CourseraService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Coursera');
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
      this.logger.log(`Coursera: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.COURSERA;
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

    this.logger.log(`Coursera: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
