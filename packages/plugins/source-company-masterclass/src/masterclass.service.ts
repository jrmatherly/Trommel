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
 * MasterClass — operator of the dominant celebrity-led streaming
 * education platform pioneered around the premium video-class
 * masterclass-by-instructor data model (founded by David Rogier
 * and Aaron Rasmussen in 2015 in San Francisco; raised $469M+
 * across rounds led by Fidelity, Eldridge Industries, IVP,
 * Javelin Venture Partners, NEA, and NewView Capital at a peak
 * $2.75B valuation in 2021; ships an annual-subscription
 * streaming product across 200+ classes taught by top-tier
 * named instructors — alongside competitors Skillshare, Udemy,
 * Coursera, Domestika, and CreativeLive — with a hybrid
 * in-office / remote workforce concentrated across the United
 * States) — publishes its consolidated careers board through
 * Greenhouse at the bare slug `masterclass` (the lowercase
 * brand name; case-asymmetric with the wire `company_name`
 * which carries the brand's CamelCase form `'MasterClass'`;
 * see Spec 075 § 10 D-05). The wire `company_name` is the
 * literal CamelCase brand string `'MasterClass'` byte-for-byte
 * (11 bytes; slug `masterclass` is also 11 bytes — slug/wire
 * EQUAL-LENGTH but byte-distinct via case at byte index 6,
 * `c` vs `C`).
 *
 * **Two structural deviations from the Honeycomb (Spec 073)
 * template** —
 *
 *   - **D-09 omitted with case-only wire asymmetry.** Honeycomb's
 *     wire was `'Honeycomb.io'` (TLD-suffix asymmetry — wire 3
 *     bytes longer than slug). MasterClass's wire is
 *     `'MasterClass'` (case-only asymmetry — same byte length
 *     as slug, byte-distinct only via the internal capital `C`
 *     at index 6). **First cohort plugin where slug and wire
 *     are equal-byte-length but byte-distinct via case alone**
 *     — distinct from Ramp Network's brand-shortening
 *     asymmetry, Scale AI's internal-whitespace asymmetry,
 *     fuboTV's brand-rebrand truncation, and Honeycomb's
 *     TLD-suffix asymmetry. Twenty-fifth cohort plugin to omit
 *     D-09; fifth slug/wire asymmetry case overall, but the
 *     first equal-length-case-only asymmetry case.
 *
 *   - **D-10 omitted.** Honeycomb's wire titles were 2 of 10
 *     padded; MasterClass's run-285 probe shows 0 of 6 titles
 *     padded (the wire is fully clean). The plugin emits
 *     `listing.title` byte-for-byte without a `.trim()` —
 *     **twelfth cohort plugin to omit D-10** (after the prior
 *     fully-clean cohort).
 *
 * Shared with Honeycomb:
 *
 *   - **D-04 — wire-shape variant 2 fallback URL.** MasterClass's
 *     tenant publishes its `absolute_url` on the modern
 *     `https://job-boards.greenhouse.io/masterclass/jobs/<id>`
 *     shape — the **sixteenth** plugin in the cohort to use
 *     variant 2 (after Vercel, Affirm, Gusto, Mercury, Buildkite,
 *     Netlify, Postman, Webflow, Attentive, Intercom, Mixpanel,
 *     Scale AI, Cameo, Carta, and Honeycomb). The fallback
 *     `jobUrl` constructor mirrors this byte-for-byte.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, MasterClass's
 *     `content` is HTML-entity-encoded so the plugin decodes
 *     entities BEFORE stripping tags. **Thirty-first** plugin
 *     in the cohort to apply D-08.
 *
 *   - **D-11 — fully-clean department pass-through.** MasterClass's
 *     wire department names are 0 of 6 padded (0 % pad rate —
 *     `'Content Production'`, `'Marketing'` × 2, `'Content'`,
 *     `'Engineering'` × 2). The plugin emits the wire
 *     `departments[0].name` byte-for-byte without a `.trim()`
 *     (the pass-through is a no-op on the clean wire data;
 *     if MasterClass adds padding upstream in the future, the
 *     pass-through observability lock catches the diff in the
 *     unit tests).
 */
const COMPANY_NAME = 'MasterClass';
const ID_PREFIX = 'masterclass-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'masterclass', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.MASTERCLASS,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class MasterclassService implements IScraper {
  private readonly logger = new Logger(MasterclassService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape MasterClass');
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
      this.logger.log(`MasterClass: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.MASTERCLASS;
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

    this.logger.log(`MasterClass: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
