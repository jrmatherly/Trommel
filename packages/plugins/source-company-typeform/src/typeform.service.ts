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
 * Typeform — operator of the dominant conversational form-builder
 * platform pioneered around the one-question-at-a-time form data
 * model (founded by David Okuniev and Robert Muñoz in 2012 in
 * Barcelona; raised $187M+ across rounds led by General Atlantic,
 * Index Ventures, and Connect Ventures at a peak $1.0B valuation;
 * ships a freemium B2C / B2B form-builder + payments + Acuity-
 * like scheduling product across the form-and-survey segment —
 * alongside competitors Google Forms, SurveyMonkey, JotForm,
 * Cognito Forms, and Tally — with a hybrid distributed workforce
 * concentrated across Barcelona, Berlin, San Francisco, and
 * Remote across Europe and the Americas) — publishes its
 * consolidated careers board through Greenhouse at the bare slug
 * `typeform` (the lowercase brand name; case-symmetric with the
 * wire `company_name === 'Typeform'`; see Spec 089 § 10 D-05).
 *
 * **One structural deviation from the Lattice (Spec 074)
 * template** — D-04 wire-shape variant 2 (Typeform variant 2
 * canonical Greenhouse host; Lattice variant 15 bare brand-
 * domain). All other axes share with Lattice: D-08 entity-
 * decode-then-tag-strip, D-09 omitted with case-symmetric bare-
 * brand wire, D-10 omitted, **D-11 applied with trailing-pad
 * form**.
 *
 * **Cohort observation of note:** Typeform is the **third cohort
 * plugin to apply D-11** (after Lattice's run-284 first-ever
 * trailing-pad application and DataCamp's run-291 first-ever
 * leading-pad application). Typeform's D-11 application is
 * trailing-pad, lifting Lattice's first-ever observation from a
 * one-off to a recurring axis.
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     **Twenty-first** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Forty-fifth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Typeform'` byte-for-byte (8 bytes —
 *     fully clean). **Thirty-eighth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 22 wire titles
 *     in the run-299 probe carry whitespace padding (the wire is
 *     fully clean — `'Account Executive - EU'`, `'Creative Project
 *     Manager'`, etc.). **Sixteenth cohort plugin to omit D-10**.
 *
 *   - **D-11 — wire-department `.trim()` applied (trailing-pad
 *     form).** 3 of 22 wire department names in the run-299
 *     probe carry trailing ASCII-space padding (`'Product '` × 2
 *     plus one other trailing-pad case; ~13.6 % pad rate). The
 *     plugin applies `.trim()` to `listing.departments?.[0]?.name`
 *     before downstream filters and emit. **Third cohort plugin
 *     to apply D-11** (after Lattice's run-284 first-ever
 *     trailing-pad application and DataCamp's run-291 first-ever
 *     leading-pad application). Typeform's trailing-pad form
 *     lifts Lattice's first-ever observation from a one-off to a
 *     recurring axis.
 */
const COMPANY_NAME = 'Typeform';
const ID_PREFIX = 'typeform-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'typeform', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.TYPEFORM,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class TypeformService implements IScraper {
  private readonly logger = new Logger(TypeformService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Typeform');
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
      this.logger.log(`Typeform: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.TYPEFORM;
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

    this.logger.log(`Typeform: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
