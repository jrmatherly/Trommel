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
 * Acurus Solutions Private Limited — operator of the
 * **Bengaluru-HQ full-service healthcare revenue-cycle-
 * management (RCM) outsourcing platform** for U.S. hospital
 * and physician-group clients across the AR-analysis /
 * charge-posting / coding / denial-management / payment-
 * posting / pre-authorization / scribe-services verticals
 * (Karnataka, India private-limited-company; operates the
 * **Central Billing Office**, **Health Information
 * Management**, **People**, **Revenue Cycle Management**,
 * and **Scribe** delivery divisions across the healthcare-
 * BPO / RCM-outsourcing segment — alongside peers R1 RCM,
 * Optum, Cognizant TriZetto Healthcare Solutions, and
 * Conifer Health Solutions — with the bulk of FY2024 ATS
 * postings concentrated in the Revenue Cycle Management
 * vertical) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `acurussolutions` (15
 * bytes; wire `company_name === 'Acurus Solutions Private
 * Limited'` 32 bytes; see Spec 186 § 10 D-09).
 *
 * **One structural deviation from the Acumen (Spec 185)
 * template** — D-09 sub-axis: case-symmetric bare-brand
 * single-token PascalCase 6-byte → first cohort observation
 * of 2-token-prefix PascalCase slug-truncation from 4-token
 * all-PascalCase wire form with corporate-legal-suffix-drop
 * (drop `'Private Limited'` legal-entity suffix; keep first-
 * 2-tokens `'Acurus Solutions'` 16 bytes; space-strip +
 * lowercase → 15-byte slug `acurussolutions`).
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/acurussolutions/jobs/<id>`.
 *     **Eighty-fifth** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-forty-second** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name omitted at runtime; wire form
 *      pass-through.** Wire `company_name === 'Acurus
 *      Solutions Private Limited'` byte-for-byte (32 bytes,
 *      4-token PascalCase + 3 ASCII spaces; every wire
 *      token PascalCase cap-at-byte-0-only). Slug
 *      `acurussolutions` 15 bytes derives from first-2-
 *      tokens `'Acurus Solutions'` (drop `'Private Limited'`
 *      corporate-legal-entity suffix), then space-strip +
 *      lowercase. **First cohort observation of 2-token-
 *      prefix PascalCase slug-truncation D-09 sub-form.**
 *      **First cohort observation of corporate-legal-
 *      suffix-drop slug-truncation.** **First cohort
 *      observation of 4-token all-PascalCase wire form with
 *      slug-truncation D-09 sub-form.** **One-hundred-and-
 *      thirty-third cohort plugin to omit D-09.**
 *
 *   4. **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     1 of 12 wire titles in the run-396 probe carries
 *     trailing ASCII-space padding (~8.3 % pad rate,
 *     trailing-only). **Eighty-sixth cohort plugin to apply
 *     D-10.**
 *
 *   5. **D-11 — fully-clean department pass-through.** 0 of 5
 *     unique wire department names padded (`'Central Billing
 *     Office'`, `'Health Information Management'`,
 *     `'People'`, `'Revenue Cycle Management'`, `'Scribe'`).
 *     Pass-through preserves byte-for-byte. **One-hundred-
 *     and-thirteenth cohort plugin** with fully-clean
 *     department pass-through.
 */
const COMPANY_NAME = 'Acurus Solutions';
const ID_PREFIX = 'acurussolutions-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'acurussolutions', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ACURUSSOLUTIONS,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AcurussolutionsService implements IScraper {
  private readonly logger = new Logger(AcurussolutionsService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Acurus Solutions');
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
      this.logger.log(`Acurus Solutions: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ACURUSSOLUTIONS;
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

    this.logger.log(`Acurus Solutions: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
