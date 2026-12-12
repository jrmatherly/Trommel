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
 * Branch Metrics, Inc. (Branch.io) — operator of the
 * **dominant mobile deep-linking + cross-platform attribution
 * platform pioneered around the universal-deferred-deep-link-
 * as-a-service data model** (founded by Alex Austin, Mike
 * Molinet, Mada Seghete, and Dmitri Gaskin in 2014 in Palo
 * Alto, California; raised ~$130M across rounds at peak ~$4B
 * valuation in February 2022 led by Founders Fund; ships
 * Branch Universal Links + Universal Email + Universal Ads,
 * Branch Attribution, Mobile Linking Platform (MLP), Journeys
 * (in-app banners), Quick Links, and Predictive Modeling +
 * SafeTrack across the mobile-deep-linking / cross-platform-
 * attribution / mobile-marketing-analytics segment —
 * alongside competitors AppsFlyer, Adjust, Kochava, Singular,
 * and Apple's own SKAdNetwork — with a hybrid distributed
 * workforce concentrated across Palo Alto (HQ), San Francisco,
 * and Remote across the United States) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `branch` (case-symmetric with the wire `company_name
 * === 'Branch'`; see Spec 121 § 10 D-05).
 *
 * **Zero structural deviations from the Pendo (Spec 118)
 * template** — making this the **twenty-fourth** Greenhouse-
 * only company-direct plugin in run-history to ship as a clean
 * re-spin. All five primary axes share with Pendo:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/branch/jobs/<id>`.
 *     **Fortieth** plugin in the cohort to use variant 2 —
 *     the cohort crosses the 40-plugin variant-2 threshold
 *     at this run.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Seventy-seventh** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Branch'` byte-for-byte (6 bytes —
 *     fully clean, case-symmetric with the lowercase 6-byte
 *     slug `branch`). **Sixty-eighth cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 11 wire
 *     titles in the run-331 probe carry trailing pad bytes;
 *     the plugin emits `listing.title` byte-for-byte without
 *     a `.trim()`. **Twenty-third cohort plugin to omit D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 11
 *     wire department names padded across 7 unique departments
 *     (`'Customer Integration'`, `'Engineering'`, `'Finance'`,
 *     `'Marketing'`, `'Sales'`, `'Security'`, `'Support
 *     Operations'` — clean multi-token forms with internal
 *     whitespace). **Sixty-first cohort plugin** with fully-
 *     clean department pass-through.
 */
const COMPANY_NAME = 'Branch';
const ID_PREFIX = 'branch-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'branch', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BRANCH,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BranchService implements IScraper {
  private readonly logger = new Logger(BranchService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Branch');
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
      this.logger.log(`Branch: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BRANCH;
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

    this.logger.log(`Branch: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
