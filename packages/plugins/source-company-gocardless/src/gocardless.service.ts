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
 * GoCardless Ltd. — operator of the **dominant bank-debit
 * recurring-payments-as-a-service platform pioneered around
 * the direct-debit / bank-payment data model** (founded by
 * Hiroki Takeuchi, Matt Robinson, and Tom Blomfield in 2011
 * in London, UK; private since the 2022 Series G round at
 * ~$2.1B unicorn valuation; ships GoCardless Direct Debit,
 * Instant Bank Pay, Protect+ (AI fraud / verified-mandates),
 * and Embedded Finance APIs across the bank-payment /
 * payment-orchestration / SME-fintech vertical — alongside
 * competitors Stripe, Adyen, Plaid Pay-by-Bank, Bottomline,
 * and Token.io — with a hybrid distributed workforce
 * concentrated across London (HQ), Paris, Munich, Melbourne,
 * and Remote across the United Kingdom, Europe, the United
 * States, and APAC) — publishes its consolidated careers
 * board through Greenhouse at the bare slug `gocardless`
 * (case-asymmetric with the wire `company_name ===
 * 'GoCardless'` PascalCase concat — same byte-count (10
 * bytes) but byte-distinct via case at TWO indices: 0 (`G`
 * vs `g`) and 2 (`C` vs `c`); see Spec 150 § 10 D-09).
 *
 * **Zero structural deviations from the PagerDuty (Spec 117)
 * template** — making this the **thirty-ninth** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. All five primary axes share with PagerDuty,
 * with a notable D-09 sub-axis observation:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/gocardless/jobs/<id>`.
 *     **Fifty-eighth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-sixth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with TWO-cap PascalCase
 *     case-asymmetric wire form.** Wire `company_name ===
 *     'GoCardless'` byte-for-byte (10 bytes — fully clean;
 *     0 of 41 padded). Slug `gocardless` is 10 bytes
 *     lowercase; case-asymmetric at TWO byte indices: 0 (`G`
 *     vs `g`) and 2 (`C` vs `c`). **7th cohort plugin with
 *     TWO-cap PascalCase D-09 sub-axis** after SoFi (caps
 *     0/2), StockX (caps 0/5), xAI (caps 0/2 lowercase
 *     first), LaunchDarkly (caps 0/6), PagerDuty (caps 0/5),
 *     and ComplyAdvantage (caps 0/6). **Caps-at-0/2 matches
 *     SoFi (Spec 102) and xAI (Spec 105) exactly** — third
 *     cohort plugin with caps-at-0/2 sub-pattern; distinct
 *     from xAI by being uppercase-first (xAI is lowercase-
 *     first). **Ninety-seventh cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     1 of 41 wire titles in the run-360 probe carries
 *     trailing ASCII-space padding (~2.4 % pad rate; `'Site
 *     Reliability Engineer '`). **Sixty-fifth cohort plugin
 *     to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 41
 *     wire department names padded across 6 unique
 *     departments (`'Customer'`, `'Marketing'`, `'People'`,
 *     `'Product Development'`, `'Risk'`, `'Sales'` — clean
 *     single-token / two-token forms). Pass-through preserves
 *     byte-for-byte. **Eighty-fifth cohort plugin** with
 *     fully-clean department pass-through.
 */
const COMPANY_NAME = 'GoCardless';
const ID_PREFIX = 'gocardless-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'gocardless', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.GOCARDLESS,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class GocardlessService implements IScraper {
  private readonly logger = new Logger(GocardlessService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape GoCardless');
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
      this.logger.log(`GoCardless: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.GOCARDLESS;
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

    this.logger.log(`GoCardless: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
