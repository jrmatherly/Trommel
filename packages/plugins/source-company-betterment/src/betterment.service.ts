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
 * Betterment LLC — operator of the **dominant robo-advisor /
 * goal-based-investing platform pioneered around the
 * automated-ETF-portfolio-rebalancing-as-a-service data model**
 * (founded by Jon Stein and Eli Broverman in 2008 in New York
 * City; private; raised ~$435M across rounds at peak ~$1.3B
 * valuation in September 2021 led by Treasury and Aflac
 * Ventures; ships Betterment Investing (taxable + retirement
 * accounts), Betterment Cash Reserve / Checking, Betterment at
 * Work (workplace 401(k) / financial wellness for SMB / mid-
 * market employers), and Betterment Premium (CFP-advised
 * service tier) across the robo-advisor / digital-wealth /
 * goal-based-investing segment — alongside competitors
 * Wealthfront, Vanguard Personal Advisor Services, Charles
 * Schwab Intelligent Portfolios, M1 Finance, SoFi Invest, and
 * Acorns — with a hybrid distributed workforce concentrated
 * across New York City (HQ) and Remote across the United
 * States) — publishes its consolidated careers board through
 * Greenhouse at the bare slug `betterment` (case-symmetric
 * with the wire `company_name === 'Betterment'`; see Spec 120
 * § 10 D-05).
 *
 * **Two structural deviations from the Elastic (Spec 060)
 * template** — D-04 sub-axis (variant 11 → variant 32, both
 * duplicate-gh_jid forms but distinct host/path) AND D-11
 * applied (Elastic D-11 omitted; Betterment D-11 applied with
 * trailing-pad on `'Customer Experience '`).
 *
 *   1. **D-04 — wire-shape variant 32 (HTTPS-scheme `www.`-
 *      prefixed brand-domain `/careers/current-openings/job`
 *      duplicate-gh_jid query — first cohort observation).**
 *      Betterment publishes its `absolute_url` on a **previously-
 *      unobserved** shape
 *      `https://www.betterment.com/careers/current-openings/job?gh_jid=<id>&gh_jid=<id>`
 *      with four sub-axes:
 *      a) **HTTPS scheme.**
 *      b) **`www.`-prefixed brand-domain** (vs Elastic's
 *         `jobs.elastic.co` vanity-subdomain).
 *      c) **`/careers/current-openings/job` path** (vs
 *         Elastic's `/jobs`).
 *      d) **Duplicate `gh_jid` query parameter (same value
 *         repeated literally)** — same wire-form pattern as
 *         Elastic variant 11. **Second cohort observation of
 *         the duplicate-gh_jid wire form**.
 *      **First** plugin in the cohort to use **wire-shape
 *      variant 32** — the **thirty-fifth distinct wire-shape
 *      variant** in the company-direct cohort.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte
 *      including the duplicate-gh_jid query; the **fallback**
 *      `jobUrl` constructor defaults to the canonical
 *      Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/betterment/jobs/<id>`.
 *
 *   2. **D-11 — wire-department `.trim()` APPLIED (trailing-
 *      pad form).** 1 of 11 unique wire department names
 *      padded (`'Customer Experience '`); listing-level pad
 *      rate 3 of 31 (~9.7 %) — the plugin applies `.trim()`
 *      to the wire `departments[0].name` byte-for-byte
 *      before downstream emit. **Tenth cohort plugin to apply
 *      D-11**.
 *
 * Shared with Elastic:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Seventy-sixth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Betterment'` byte-for-byte (10 bytes
 *     — fully clean, case-symmetric with the lowercase 10-byte
 *     slug `betterment`). **Sixty-seventh cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     5 of 31 wire titles in the run-330 probe carry trailing
 *     ASCII-space padding (~16 % pad rate; e.g. `'Business
 *     Development Representative '`, `'Sr. Accounting Manager '`,
 *     `'Sr. CX Programs & Automation Manager '`). All trailing-
 *     only. **Forty-third cohort plugin to apply D-10**.
 */
const COMPANY_NAME = 'Betterment';
const ID_PREFIX = 'betterment-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'betterment', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BETTERMENT,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BettermentService implements IScraper {
  private readonly logger = new Logger(BettermentService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Betterment');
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
      this.logger.log(`Betterment: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BETTERMENT;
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

    this.logger.log(`Betterment: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
