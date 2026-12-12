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
 * Bloomreach, Inc. — operator of the **dominant ecommerce-AI
 * platform combining commerce-experience cloud, content-
 * management, discovery / search, marketing-automation, and
 * customer-data** (founded by Raj De Datta and Ashutosh Garg
 * in 2009 in Mountain View, CA; private since the 2022
 * Goldman Sachs $175M round at ~$2.2B valuation; ships
 * Bloomreach Discovery (search + merchandising), Bloomreach
 * Engagement (CDP + marketing-automation), Bloomreach
 * Content (headless CMS), and Bloomreach Clarity (AI
 * conversational shopping) across the ecommerce-personalisation
 * / B2C-retail / consumer-goods vertical — alongside competitors
 * Algolia, Salesforce Commerce Cloud, Adobe Experience Manager,
 * Klaviyo, Braze — with a hybrid distributed workforce
 * concentrated across Mountain View (HQ), Bratislava (engineering
 * HQ), Brno, Amsterdam, and Remote across the United States and
 * Europe) — publishes its consolidated careers board through
 * Greenhouse at the bare slug `bloomreach` (case-symmetric with
 * the wire `company_name === 'Bloomreach'`; see Spec 139 § 4).
 *
 * **Zero structural deviations from the Doximity (Spec 127)
 * template** — making this the **thirty-fifth** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. All five primary axes share with Doximity,
 * with a notable D-10 sub-axis observation:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/bloomreach/jobs/<id>`.
 *     **Fifty-third** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Ninety-fifth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Bloomreach'` byte-for-byte (10 bytes —
 *     fully clean, case-symmetric with the lowercase 10-byte
 *     slug `bloomreach`). **Eighty-sixth cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     10 of 78 wire titles in the run-349 probe carry trailing
 *     padding (~12.8 % pad rate). **Fifty-eighth cohort plugin
 *     to apply D-10**. **First cohort observation of mojibake-
 *     NBSP trailing-pad sub-axis** — 1 of the 10 padded titles
 *     carries a `c3 82 c2 a0` byte-sequence (`'Senior Security
 *     & Compliance Analyst Â '` — wire-side double-UTF-8-
 *     encoded NBSP). JavaScript `String.prototype.trim()`
 *     includes U+00A0 NBSP in its `WhiteSpace` set so the
 *     trailing NBSP is stripped; the residual mojibake `Â`
 *     (U+00C2) byte remains by-design — wire-faithful.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 76
 *     wire department names padded across 8 unique departments
 *     (`'Engineering'`, `'G&A - FLS'`, `'G&A - GIST'`, `'G&A -
 *     People'`, `'Marketing'`, `'Operations'`, `'Product'`,
 *     `'Revenue'` — clean multi-token forms with internal
 *     whitespace, ampersands, and hyphens). Pass-through
 *     preserves byte-for-byte. **Seventy-sixth cohort plugin**
 *     with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Bloomreach';
const ID_PREFIX = 'bloomreach-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'bloomreach', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BLOOMREACH,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BloomreachService implements IScraper {
  private readonly logger = new Logger(BloomreachService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Bloomreach');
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
      this.logger.log(`Bloomreach: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BLOOMREACH;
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

    this.logger.log(`Bloomreach: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
