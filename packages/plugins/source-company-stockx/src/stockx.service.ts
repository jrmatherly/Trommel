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
 * StockX, LLC. — operator of the **dominant
 * authentication-first secondary-marketplace platform pioneered
 * around the live-bid-and-ask sneakers / streetwear / collectibles
 * data model** (founded by Josh Luber, Greg Schwartz, Dan
 * Gilbert (the Quicken Loans / Cleveland Cavaliers founder), and
 * Chris Kaufman in 2015 in Detroit; raised ~$695M across rounds
 * at peak ~$3.8B valuation in April 2021 led by Tiger Global,
 * Whale Rock, and Altimeter Capital; pivoted from a flip-only
 * marketplace to a Stock-X-branded "current culture stock-
 * exchange" with global authentication centers; ships sneakers,
 * streetwear, electronics, trading cards, and collectibles
 * across the secondary-resale segment — alongside competitors
 * GOAT, eBay Authenticity Guarantee, Grailed, Sotheby's
 * collectibles, and Whatnot — with a hybrid distributed
 * workforce concentrated across Detroit (HQ), New York,
 * London, Tokyo, Bangalore, Eindhoven, and Remote across the
 * United States) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `stockx` (the lowercase
 * concatenated brand-stem; case-asymmetric with the wire
 * `company_name === 'StockX'` PascalCase concat — same byte-
 * count (6 bytes) but byte-distinct via case at TWO indices —
 * see Spec 103 § 10 D-05).
 *
 * **One structural deviation from the DataCamp (Spec 075)
 * template** — D-11 sub-axis: StockX's `'Customer Service '`
 * trailing-space pad form vs DataCamp's `' IT'` leading-space
 * pad form. Both apply D-11; the deviation is on the pad-
 * directionality sub-axis only.
 *
 *   1. **D-11 — wire-department `.trim()` applied (trailing-
 *      pad form on a single department record).** 5 of 25
 *      listings carry `departments[0].name === 'Customer
 *      Service '` with single-trailing-ASCII-space padding (1
 *      of 7 unique department names is padded; ~20 % listing-
 *      level pad rate). Distinct from DataCamp's leading-pad
 *      form. **Seventh cohort plugin to apply D-11** (after
 *      Lattice / DataCamp / Typeform / BILL / Dollar Shave
 *      Club / HelloFresh).
 *
 * Shared with DataCamp:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse
 *     host).** `https://job-boards.greenhouse.io/stockx/jobs/<id>`.
 *     **Twenty-ninth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Fifty-ninth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with PascalCase TWO-cap
 *     same-byte-count case-asymmetry.** Wire `company_name ===
 *     'StockX'` byte-for-byte (6 bytes, PascalCase concat;
 *     same byte-count as the lowercase 6-byte slug `stockx`
 *     but byte-distinct via case at TWO indices — `'S'` vs
 *     `'s'` at index 0 AND `'X'` vs `'x'` at index 5).
 *     **Second cohort observation of TWO-cap PascalCase same-
 *     byte-count case-asymmetry** (after SoFi's run-312 first-
 *     ever observation at indices 0/2 — StockX's caps at
 *     indices 0/5 are positionally distinct). **Fifty-second
 *     cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 25 wire
 *     titles in the run-313 probe carry whitespace padding.
 *     **Twenty-first cohort plugin to omit D-10**.
 */
const COMPANY_NAME = 'StockX';
const ID_PREFIX = 'stockx-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'stockx', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.STOCKX,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class StockXService implements IScraper {
  private readonly logger = new Logger(StockXService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape StockX');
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
      this.logger.log(`StockX: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.STOCKX;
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

    this.logger.log(`StockX: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
