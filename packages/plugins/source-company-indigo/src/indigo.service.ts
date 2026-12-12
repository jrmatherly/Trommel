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
 * Indigo Agriculture, Inc. — operator of the **agricultural-
 * microbiome / regenerative-farming platform pioneered around
 * the carbon-sequestration data model** (founded by Geoffrey
 * von Maltzahn, Ignacio Martinez, and Flagship Pioneering in
 * 2014 in Boston, MA; private since the 2022 Series F round
 * at ~$3.5B unicorn valuation; ships Indigo Carbon (carbon-
 * sequestration credits), Indigo Marketplace (grain trading),
 * and microbial seed-treatment products across the agtech /
 * regenerative-agriculture / climate-credits vertical —
 * alongside competitors Pivot Bio, Boomitra, Truterra, and
 * Nutrien Ag Solutions — with a hybrid distributed workforce
 * concentrated across Boston (HQ), Charleston SC, Memphis
 * TN, Buenos Aires, and Remote across the United States and
 * South America) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `indigo` (case-
 * symmetric with the wire `company_name === 'Indigo'`; see
 * Spec 157 § 10 D-09).
 *
 * **One structural deviation from the Lookout (Spec 083)
 * template** — D-04 sub-axis (variant 20 → variant 2
 * canonical Greenhouse host).
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/indigo/jobs/<id>`.
 *     **Sixty-third** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-thirteenth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Indigo'` byte-for-byte (6 bytes —
 *     fully clean, case-symmetric with the lowercase 6-byte
 *     slug `indigo` after casefold). 0 of 1 padded.
 *     **One-hundred-and-fourth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 1 wire
 *     titles in the run-367 probe carry pad bytes. The
 *     plugin emits `listing.title` byte-for-byte without a
 *     `.trim()`. **Thirty-second cohort plugin to omit D-10**.
 *     (Note: low-volume sample (1 listing) — D-10
 *     determination is provisional based on observed wire
 *     cleanliness.)
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 1
 *     wire department names padded across 1 unique department
 *     (`'People'` — clean single-token form). **Ninetieth
 *     cohort plugin** with fully-clean department pass-
 *     through — **the cohort crosses the 90-plugin D-11-
 *     omission threshold at this run.**
 */
const COMPANY_NAME = 'Indigo';
const ID_PREFIX = 'indigo-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'indigo', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.INDIGO,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class IndigoService implements IScraper {
  private readonly logger = new Logger(IndigoService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Indigo');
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
      this.logger.log(`Indigo: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.INDIGO;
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

    this.logger.log(`Indigo: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
