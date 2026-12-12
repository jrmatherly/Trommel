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
 * Shopmonkey, Inc. (Shopmonkey.io) — operator of the
 * **vertical-SaaS shop-management + point-of-sale platform
 * pioneered around the all-in-one auto-repair-shop /
 * independent-mechanic / collision-shop operations data
 * model** (founded by Ashot Iskandarian in 2016 in Morgan
 * Hill, California; raised ~$285M across rounds at peak
 * ~$1.5B valuation in June 2022 led by Bessemer Venture
 * Partners, Index Ventures, and Headline; ships Shopmonkey
 * Cloud (cloud-native shop-management — repair orders,
 * inventory, parts ordering, customer communications),
 * Shopmonkey Pay (integrated card-present / card-not-
 * present payments), Shopmonkey Marketing (lead-capture +
 * appointment scheduling), and Shopmonkey Reporting
 * (operational analytics) across the auto-repair-shop /
 * collision-shop / vertical-SaaS POS segment — alongside
 * competitors Tekmetric, Mitchell 1, ALLDATA, NAPA TRACS,
 * RepairShopr, and AutoLeap — with a hybrid distributed
 * workforce concentrated across Morgan Hill (HQ), Las
 * Vegas, and Remote across the United States) — publishes
 * its consolidated careers board through Greenhouse at the
 * bare slug `shopmonkey` (case-symmetric with the wire
 * `company_name === 'Shopmonkey'`; see Spec 170 § 10 D-05).
 *
 * **One D-10 sub-axis deviation from the Justworks (Spec 129)
 * template** — Justworks D-10 was applied (5 of 82 padded
 * with first-cohort double-trailing-space pad form), whereas
 * Shopmonkey D-10 is **OMITTED** (0 of 9 wire titles padded
 * — fully-clean title set; no `.trim()` operation). **Forty-
 * ninth near-clean re-spin** in run-history.
 *
 *   1. **D-04 — wire-shape variant 10 (legacy hosted-board apex).**
 *     `https://boards.greenhouse.io/shopmonkey/jobs/<id>?gh_jid=<id>`.
 *     **Eighth** plugin in the cohort to use variant 10 (after
 *     Chime, Faire, Flexport, Braze, Descript, Justworks, Founders).
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *
 *   3. **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Shopmonkey'` byte-for-byte (10 bytes —
 *     fully clean, case-symmetric with the lowercase 10-byte
 *     slug `shopmonkey`).
 *
 *   4. **D-10 — wire-title trim OMITTED.** 0 of 9 wire titles
 *      in the run-380 probe carry whitespace padding. The
 *      plugin emits `listing.title` byte-for-byte without a
 *      `.trim()`. Distinct from Justworks (D-10 applied) by
 *      sub-axis only — the wire surface here observes a
 *      fully-clean title set.
 *
 *   5. **D-11 — fully-clean department pass-through.** 0 of 6
 *      unique wire department names padded (`'Business
 *      Development'`, `'Engineering'`, `'General- DNU'`,
 *      `'Implementation'`, `'Product Management'`, `'Sales
 *      Development'` — clean multi-token forms with internal
 *      whitespace and internal hyphenation; `'General- DNU'`
 *      is an archive marker carried byte-for-byte).
 */
const COMPANY_NAME = 'Shopmonkey';
const ID_PREFIX = 'shopmonkey-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'shopmonkey', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.SHOPMONKEY,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ShopmonkeyService implements IScraper {
  private readonly logger = new Logger(ShopmonkeyService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Shopmonkey');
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
      this.logger.log(`Shopmonkey: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.SHOPMONKEY;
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

    this.logger.log(`Shopmonkey: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
