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
 * Founders Green Animal Hospital — operator of a **veterinary-
 * specialty animal-hospital + emergency / referral practice
 * pioneered around the multi-disciplinary companion-animal
 * clinical-care data model** (an independent veterinary
 * hospital practice; ships small-animal medicine, surgery,
 * emergency / critical care, dentistry, and rehabilitation
 * services across the consumer-veterinary / companion-animal-
 * care vertical) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `founders` (case-
 * asymmetric vs the wire `company_name === 'Founders Green
 * Animal Hospital'` — slug truncates the wire to the first
 * token only; see Spec 148 § 10 D-09).
 *
 * **One structural deviation from the BEAM (Spec 136)
 * template** — D-04 sub-axis (variant 2 → variant 10 legacy
 * hosted-board apex).
 *
 *   - **D-04 — wire-shape variant 10 (legacy hosted-board apex).**
 *     `https://boards.greenhouse.io/founders/jobs/<id>?gh_jid=<id>`.
 *     **Seventh** plugin in the cohort to use variant 10 after
 *     Chime, Faire, Flexport, Braze, Descript, and Justworks.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-fourth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with THIRD-COHORT
 *     slug-truncation asymmetric wire form.** Wire
 *     `company_name === 'Founders Green Animal Hospital'`
 *     byte-for-byte (30 bytes — FOUR-token legal-entity name
 *     with internal whitespace). Slug `founders` is 8 bytes
 *     lowercase — matches the first token only; truncates 3
 *     trailing tokens (`Green Animal Hospital`). **Third
 *     cohort observation of slug-truncation D-09 sub-axis**
 *     after Oscar (Spec 133 — slug-extra-word, 1 token added
 *     beyond slug — `'Oscar Health'`) and BEAM (Spec 136 —
 *     slug-acronym-expansion — slug `beam` is acronym only,
 *     wire `'Bridge to Enter Advanced Mathematics (BEAM)'`
 *     43 bytes). Founders has the **largest slug-token-
 *     truncation factor in cohort to date** (4 tokens dropped
 *     beyond slug vs Oscar's 1 token added). **Ninety-fifth
 *     cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 3 wire
 *     titles in the run-358 probe carry pad bytes. The plugin
 *     emits `listing.title` byte-for-byte without a `.trim()`.
 *     **Twenty-ninth cohort plugin to omit D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 3
 *     wire department names padded across 3 unique departments
 *     (`'Assistants'`, `'Reception'`, `'Technicians'` — clean
 *     single-token forms). Pass-through preserves byte-for-
 *     byte. **Eighty-third cohort plugin** with fully-clean
 *     department pass-through.
 */
const COMPANY_NAME = 'Founders Green Animal Hospital';
const ID_PREFIX = 'founders-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'founders', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.FOUNDERS,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class FoundersService implements IScraper {
  private readonly logger = new Logger(FoundersService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Founders Green Animal Hospital');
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
      this.logger.log(`Founders Green Animal Hospital: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.FOUNDERS;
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

    this.logger.log(`Founders Green Animal Hospital: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
