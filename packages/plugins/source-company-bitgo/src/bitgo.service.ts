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
 * BitGo Holdings, Inc. — operator of the **dominant
 * institutional-crypto-custody and digital-asset-trust
 * platform pioneered around the multi-signature cold-storage
 * data model** (founded by Mike Belshe and Ben Davenport in
 * 2013 in Palo Alto, CA; private since the 2023 Series C
 * round at ~$1.75B unicorn valuation; ships BitGo Custody
 * (multi-sig wallets + qualified-trust storage), BitGo Trust
 * (regulated trust company), BitGo Prime (institutional
 * trading + lending), and BitGo Portfolio (digital-asset
 * analytics) across the institutional-crypto / digital-
 * asset-custody / regulated-trust vertical — alongside
 * competitors Anchorage Digital, Coinbase Custody, Fireblocks,
 * and NYDIG — with a hybrid distributed workforce
 * concentrated across Palo Alto (HQ), New York, and Remote
 * across the United States, Europe, and APAC) — publishes
 * its consolidated careers board through Greenhouse at the
 * bare slug `bitgo` (case-asymmetric with the wire
 * `company_name === 'BitGo'` PascalCase concat — same byte-
 * count (5 bytes) but byte-distinct via case at TWO indices:
 * 0 (`B` vs `b`) and 3 (`G` vs `g`); see Spec 154 § 10
 * D-09).
 *
 * **Zero structural deviations from the PagerDuty (Spec 117)
 * template** — making this the **forty-first** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. All five primary axes share with PagerDuty,
 * with notable D-09 + D-10 sub-axis observations:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/bitgo/jobs/<id>`.
 *     **Sixty-first** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-tenth** cohort plugin to apply D-08
 *     — **the cohort crosses the 110-plugin D-08-application
 *     threshold at this run.**
 *
 *   - **D-09 — brand-name trim omitted with TWO-cap PascalCase
 *     case-asymmetric wire form.** Wire `company_name ===
 *     'BitGo'` byte-for-byte (5 bytes — fully clean; 0 of 47
 *     padded). Slug `bitgo` is 5 bytes lowercase; case-
 *     asymmetric at TWO byte indices: 0 (`B` vs `b`) and 3
 *     (`G` vs `g`). **8th cohort plugin with TWO-cap
 *     PascalCase D-09 sub-axis** after SoFi (caps 0/2),
 *     StockX (caps 0/5), xAI (caps 0/2 lowercase first),
 *     LaunchDarkly (caps 0/6), PagerDuty (caps 0/5),
 *     ComplyAdvantage (caps 0/6), and GoCardless (caps 0/2).
 *     **NEW caps-at-0/3 sub-pattern** — distinct from all
 *     prior TWO-cap PascalCase plugins. **One-hundred-and-
 *     first cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (mixed pad form).**
 *     5 of 47 wire titles in the run-364 probe carry pad
 *     bytes (~10.6 % pad rate). 1 trailing-pad (`'Backend
 *     Engineer E2 - Trade '`) + **1 triple-trailing-space
 *     pad** (`'Mobile Software Engineer E3 - (React Native)
 *     '` — 3 ASCII trailing spaces; **2nd cohort observation
 *     of triple-pad form** after Formlabs Spec 147) + **3
 *     leading-pad** (`' Senior Director Risk Management'` —
 *     same title across 3 listings; **6th cohort observation
 *     of leading-pad sub-axis** after Chainguard / Oscar /
 *     Celonis / Formlabs / GoFundMe). `.trim()` is byte-
 *     count agnostic and handles all pad widths and positions
 *     transparently. **Sixty-ninth cohort plugin to apply
 *     D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 47
 *     wire department names padded across 11 unique
 *     departments (`'Compliance'`, `'Digital Technology'`,
 *     `'Engineering'`, `'Finance'`, `'Marketing'`,
 *     `'Operations'`, `'Risk'`, `'Sales'`, `'Sales
 *     Solutions'`, `'Security'`, `'Trust'`). Pass-through
 *     preserves byte-for-byte. **Eighty-eighth cohort plugin**
 *     with fully-clean department pass-through.
 */
const COMPANY_NAME = 'BitGo';
const ID_PREFIX = 'bitgo-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'bitgo', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BITGO,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BitgoService implements IScraper {
  private readonly logger = new Logger(BitgoService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape BitGo');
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
      this.logger.log(`BitGo: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BITGO;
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

    this.logger.log(`BitGo: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
