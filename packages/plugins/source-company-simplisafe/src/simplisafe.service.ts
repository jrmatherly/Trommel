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
 * SimpliSafe Inc. — operator of the **dominant DIY wireless
 * home-security-as-a-service platform pioneered around the
 * self-install professionally-monitored security data model**
 * (founded by Chad Laurans and Eleanor Laurans in 2006 in
 * Boston, MA; private equity-backed since the 2018 Hellman &
 * Friedman buyout at ~$1B+ enterprise valuation; ships
 * SimpliSafe Wireless Home Security Systems, Outdoor Camera,
 * Smart Alarm Wireless Indoor Camera, Active Guard Outdoor
 * Protection, and Pro-Premium Monitoring across the
 * residential home-security / smart-home / professionally-
 * monitored-alarm vertical — alongside competitors ADT, Ring
 * (Amazon), Vivint, Brinks Home, and Frontpoint — with a
 * hybrid distributed workforce concentrated across Boston
 * (HQ), Manchester (UK), Richmond (VA manufacturing), and
 * Remote across the United States and the United Kingdom) —
 * publishes its consolidated careers board through Greenhouse
 * at the bare slug `simplisafe` (case-asymmetric with the
 * wire `company_name === 'SimpliSafe'` PascalCase concat —
 * same byte-count (10 bytes) but byte-distinct via case at
 * TWO indices: 0 (`S` vs `s`) and 6 (`S` vs `s`); see Spec
 * 171 § 10 D-09).
 *
 * **One structural deviation from the GoCardless (Spec 150)
 * template** — D-09 sub-axis only: caps-at-0/2 → caps-at-0/6
 * (TWO-cap PascalCase shape preserved; only the byte index of
 * the second capital shifts). **Fiftieth near-clean re-spin**
 * in run history. All five primary axes match GoCardless,
 * with a notable D-09 sub-axis observation:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/simplisafe/jobs/<id>`.
 *     **Seventy-third** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-twenty-seventh** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with TWO-cap PascalCase
 *     case-asymmetric wire form.** Wire `company_name ===
 *     'SimpliSafe'` byte-for-byte (10 bytes — fully clean;
 *     0 of 42 padded). Slug `simplisafe` is 10 bytes
 *     lowercase; case-asymmetric at TWO byte indices: 0 (`S`
 *     vs `s`) and 6 (`S` vs `s`). **8th cohort plugin with
 *     TWO-cap PascalCase D-09 sub-axis** after SoFi (caps
 *     0/2), StockX (caps 0/5), xAI (caps 0/2 lowercase
 *     first), LaunchDarkly (caps 0/6), PagerDuty (caps 0/5),
 *     ComplyAdvantage (caps 0/6), and GoCardless (caps 0/2).
 *     **Caps-at-0/6 matches LaunchDarkly (Spec 102) and
 *     ComplyAdvantage (Spec 141) exactly** — third cohort
 *     plugin with caps-at-0/6 sub-pattern. **One-hundred-
 *     and-eighteenth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     6 of 42 wire titles in the run-381 probe carry
 *     trailing ASCII-space padding (~14.3 % pad rate, all
 *     trailing-only — `'Customer Analytics Manager,
 *     Activations & Adoption '` (twice across two listings),
 *     `'ECommerce Growth Manager '`, `'Product Compliance
 *     Specialist '`, `'Senior Automation Engineer
 *     (Firmware) '`, `'Staff IAM Engineer '`). **Seventy-
 *     eighth cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 42
 *     wire department names padded across 8 unique
 *     departments (`'Customer Experience & Monitoring'`,
 *     `'Engineering'`, `'Enterprise Info Systems'`,
 *     `'Finance'`, `'IT & InfoSec'`, `'Manufacturing
 *     Operations & Logistics'`, `'Marketing'`, `'Product'`
 *     — clean multi-token forms with internal whitespace,
 *     ampersands, and slashes). Pass-through preserves
 *     byte-for-byte. **One-hundred-and-second cohort plugin**
 *     with fully-clean department pass-through.
 */
const COMPANY_NAME = 'SimpliSafe';
const ID_PREFIX = 'simplisafe-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'simplisafe', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.SIMPLISAFE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class SimplisafeService implements IScraper {
  private readonly logger = new Logger(SimplisafeService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape SimpliSafe');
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
      this.logger.log(`SimpliSafe: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.SIMPLISAFE;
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

    this.logger.log(`SimpliSafe: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
