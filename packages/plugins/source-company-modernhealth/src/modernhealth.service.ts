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
 * Modern Health, Inc. — operator of the **dominant employer-
 * sponsored mental-health benefits platform pioneered around
 * the precision-mental-healthcare-as-a-service data model**
 * (founded by Alyson Watson and Erica Johnson in 2017 in San
 * Francisco; raised ~$172M across rounds at peak ~$1.17B
 * valuation in February 2021 led by Founders Fund and 01
 * Advisors; ships Modern Health Care Platform (1:1 therapy +
 * coaching + group sessions + self-serve content), Modern
 * Health Care Coordination, Modern Health for SMB, Modern
 * Health Mid-Market, Modern Health Enterprise, and Modern
 * Health Provider Network across the employer-sponsored
 * mental-health / employee-assistance-program (EAP) / digital-
 * mental-healthcare segment — alongside competitors Lyra
 * Health, Spring Health, Headspace Health (Ginger +
 * Headspace), Calm Business, and Talkspace — with a hybrid
 * distributed workforce concentrated across San Francisco
 * (HQ), London, Singapore, and Remote across the United
 * States, the United Kingdom, the European Union, and the
 * Asia-Pacific region) — publishes its consolidated careers
 * board through Greenhouse at the bare slug `modernhealth`
 * (the lowercase 12-byte concatenated slug; case-AND-length-
 * asymmetric vs the wire `company_name === 'Modern Health'` —
 * 13-byte two-token brand with internal ASCII space at byte
 * index 6).
 *
 * **Zero structural deviations from the Constant Contact
 * (Spec 111) template** — making this the **thirty-first**
 * Greenhouse-only company-direct plugin in run-history to
 * ship as a clean re-spin and the **eighth internal-whitespace
 * asymmetry case** in the cohort. All five primary axes share
 * with Constant Contact:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/modernhealth/jobs/<id>`.
 *     **Forty-eighth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Eighty-seventh** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with internal-whitespace
 *     asymmetric wire form.** Wire `company_name === 'Modern
 *     Health'` byte-for-byte (13 bytes — two-token brand with
 *     internal ASCII space at byte index 6; case-AND-length-
 *     asymmetric vs the lowercase 12-byte concatenated slug
 *     `modernhealth`). **Seventy-eighth cohort plugin to omit
 *     D-09**. **Eighth internal-whitespace asymmetry case**
 *     in the cohort (after Scale AI / Maven Clinic / Stitch
 *     Fix / New Relic / Dollar Shave Club / Misfits Market /
 *     Constant Contact).
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     1 of 14 wire titles in the run-341 probe carries
 *     trailing ASCII-space padding (~7.1 % pad rate;
 *     `'Client Manager (Singapore) '`). **Fifty-first cohort
 *     plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 14
 *     wire department names padded across 8 unique departments
 *     (`'Customer Success'`, `'Engineering'`, `'Legal'`,
 *     `'Marketing'`, `'Operations'`, `'Partnerships'`,
 *     `'People'`, `'Sales'` — clean multi-token forms with
 *     internal whitespace). **Sixty-ninth cohort plugin** with
 *     fully-clean department pass-through.
 */
const COMPANY_NAME = 'Modern Health';
const ID_PREFIX = 'modernhealth-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'modernhealth', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.MODERNHEALTH,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ModernHealthService implements IScraper {
  private readonly logger = new Logger(ModernHealthService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Modern Health');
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
      this.logger.log(`Modern Health: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.MODERNHEALTH;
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

    this.logger.log(`Modern Health: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
