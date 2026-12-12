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
 * Blend Labs, Inc. — operator of the **dominant US-mortgage-
 * origination + consumer-banking digital-platform pioneered
 * around the cloud-native-loan-origination data model**
 * (founded by Nima Ghamsari, Erin Collard, and Eugene
 * Marinelli in 2012 in San Francisco; public on the NYSE
 * since July 2021 IPO under ticker `BLND` at ~$3.6B initial
 * valuation; ships Blend Mortgage (loan origination for
 * ~285+ banks/credit unions including Wells Fargo and US
 * Bank), Blend Consumer Banking, Blend Title 365, and Blend
 * Builder (no-code workflow builder) across the mortgage-
 * tech / consumer-banking-software / digital-lending segment
 * — alongside competitors ICE Mortgage Technology (Encompass),
 * Rocket Pro, MeridianLink, Black Knight, Roostify, and Built
 * — with a hybrid distributed workforce concentrated across
 * San Francisco (HQ), Austin, and Remote across the United
 * States) — publishes its consolidated careers board through
 * Greenhouse at the bare slug `blend` (case-symmetric with
 * the wire `company_name === 'Blend'`; see Spec 138 § 10
 * D-05).
 *
 * **Zero structural deviations from the Doximity (Spec 127)
 * template** — making this the **thirty-fourth** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. All five primary axes share with Doximity,
 * with a notable D-11 sub-axis observation:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/blend/jobs/<id>`.
 *     **Fifty-second** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Ninety-fourth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Blend'` byte-for-byte (5 bytes —
 *     fully clean, case-symmetric with the lowercase 5-byte
 *     slug `blend`). **Eighty-fifth cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     1 of 7 wire titles in the run-348 probe carries
 *     trailing ASCII-space padding (~14.3 % pad rate;
 *     `'Customer Success Manager '`). **Fifty-seventh cohort
 *     plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through with
 *     FIRST-COHORT company-suffix dept naming sub-axis.** 0
 *     of 7 wire department names padded across 4 unique
 *     departments — but **all 4 follow a `<dept-name>- Blend
 *     Labs` company-suffix convention** (`'Customer Success-
 *     Blend Labs'`, `'Growth Team- Blend Labs'`,
 *     `'Relationship Management - Blend Labs'`, `'Sales
 *     Engineering- Blend Labs'`). **First cohort observation
 *     of company-suffix dept naming convention** — every dept
 *     name carries the trailing `- Blend Labs` legal-entity
 *     suffix. Pass-through preserves byte-for-byte. **Seventy-
 *     fifth cohort plugin** with fully-clean department pass-
 *     through.
 */
const COMPANY_NAME = 'Blend';
const ID_PREFIX = 'blend-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'blend', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BLEND,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BlendService implements IScraper {
  private readonly logger = new Logger(BlendService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Blend');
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
      this.logger.log(`Blend: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BLEND;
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

    this.logger.log(`Blend: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
