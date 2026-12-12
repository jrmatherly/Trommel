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
 * Fox Creek Veterinary Hospital - Wildwood — operator of a
 * **veterinary-specialty animal-hospital + urgent-care
 * practice pioneered around the multi-disciplinary companion-
 * animal clinical-care data model** (an independent veterinary
 * hospital practice in the Wildwood region; ships small-
 * animal medicine, surgery, urgent care, dentistry, and
 * rehabilitation services across the consumer-veterinary /
 * companion-animal-care vertical) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `fox` (case-asymmetric vs the wire `company_name ===
 * 'Fox Creek Veterinary Hospital - Wildwood'` — slug truncates
 * the wire to the first token only; see Spec 149 § 10 D-09).
 *
 * **Zero structural deviations from the BEAM (Spec 136)
 * template** — making this the **thirty-eighth** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. All five primary axes share with BEAM, with
 * a notable D-09 sub-axis observation:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/fox/jobs/<id>`.
 *     **Fifty-seventh** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-fifth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with FOURTH-COHORT
 *     slug-truncation asymmetric wire form.** Wire
 *     `company_name === 'Fox Creek Veterinary Hospital -
 *     Wildwood'` byte-for-byte (40 bytes — six-token legal-
 *     entity name with internal whitespace and hyphen
 *     separator). Slug `fox` is 3 bytes lowercase — matches
 *     the first token only; truncates 5 trailing tokens
 *     (`Creek Veterinary Hospital - Wildwood`). **Fourth
 *     cohort observation of slug-truncation D-09 sub-axis**
 *     after Oscar (Spec 133 — slug-extra-word, 1 token added),
 *     BEAM (Spec 136 — slug-acronym-expansion), and Founders
 *     (Spec 148 — 4 tokens dropped). **Fox has the NEW
 *     largest slug-token-truncation factor in cohort to date**
 *     — 5 tokens dropped beyond the slug-matching first
 *     token, exceeding Founders's prior record of 4. **Ninety-
 *     sixth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 5 wire
 *     titles in the run-359 probe carry pad bytes. The plugin
 *     emits `listing.title` byte-for-byte without a `.trim()`.
 *     **Thirtieth cohort plugin to omit D-10 — the cohort
 *     crosses the 30-plugin D-10-omission threshold at this
 *     run.**
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 5
 *     wire department names padded across 4 unique
 *     departments (`'Externships'`, `'Reception'`,
 *     `'Technicians'`, `'Veterinary Doctors'` — clean single-
 *     token / two-token forms). Pass-through preserves byte-
 *     for-byte. **Eighty-fourth cohort plugin** with fully-
 *     clean department pass-through.
 */
const COMPANY_NAME = 'Fox Creek Veterinary Hospital - Wildwood';
const ID_PREFIX = 'fox-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'fox', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.FOX,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class FoxService implements IScraper {
  private readonly logger = new Logger(FoxService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Fox Creek Veterinary Hospital - Wildwood');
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
      this.logger.log(`Fox Creek Veterinary Hospital - Wildwood: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.FOX;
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

    this.logger.log(`Fox Creek Veterinary Hospital - Wildwood: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
