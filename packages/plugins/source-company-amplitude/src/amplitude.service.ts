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
 * Amplitude, Inc. — operator of the **dominant digital-analytics
 * platform pioneered around the product-analytics +
 * behavioural-cohort + experimentation data model** (founded by
 * Spenser Skates, Curtis Liu, and Jeffrey Wang in 2012 in San
 * Francisco; Nasdaq-listed (AMPL) since September 2021 direct
 * listing at $4.6B initial valuation; expanded from product-
 * analytics to a full Digital Analytics Platform with Audiences,
 * Experiment, Recommend, CDP, and Session Replay; ships
 * Amplitude Free / Plus / Enterprise tiers across the product-
 * analytics / experimentation / digital-analytics segment —
 * alongside competitors Mixpanel, Heap, Pendo, FullStory,
 * Fullstack, and Posthog — with a hybrid distributed workforce
 * concentrated across San Francisco (HQ), New York, London,
 * Singapore, and Remote across the United States, UK, EU, and
 * APAC) — publishes its consolidated careers board through
 * Greenhouse at the bare slug `amplitude` (the lowercase brand
 * name; case-symmetric AFTER trim with the wire `company_name
 * === 'Amplitude '` 10-byte trailing-space-padded form — see
 * Spec 107 § 10 D-05 / D-09).
 *
 * **Two structural deviations from the Fivetran (Spec 082)
 * template** — D-04 sub-axis (Amplitude variant 2 vs Fivetran
 * variant 19); D-10 application (Amplitude applies trailing-
 * pad form vs Fivetran omits).
 *
 *   1. **D-09 — wire-`company_name` `.trim()` applied with
 *      TRAILING-space pad sub-axis.** All 60 wire `company_name`
 *      records carry a single trailing ASCII space —
 *      `'Amplitude '` byte-for-byte (10 bytes; trim → 9-byte
 *      `'Amplitude'`). 100 % pad rate. **Third cohort plugin
 *      to apply D-09** (after Fivetran's run-292 first-ever
 *      trailing-space `'Fivetran '` application and sweetgreen's
 *      run-314 leading-space `' sweetgreen'` application).
 *      **Second cohort observation of TRAILING-space D-09
 *      application** — confirms trailing-pad as a recurring sub-
 *      axis (Fivetran first, Amplitude second). The plugin
 *      applies `.trim()` to `listing.company_name` before emit
 *      so the emitted `companyName === 'Amplitude'` (9 bytes).
 *
 *   2. **D-04 — wire-shape variant 2 (canonical Greenhouse
 *      host).** `https://job-boards.greenhouse.io/amplitude/jobs/<id>`.
 *      **Thirty-second** plugin in the cohort to use variant 2.
 *      Distinct from Fivetran's variant 19 bare-brand-domain
 *      careers shape.
 *
 * Shared with Fivetran:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Sixty-third** plugin to apply D-08.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     3 of 60 wire titles in the run-317 probe carry trailing
 *     ASCII-space padding (~5.0 % pad rate). **Thirty-first
 *     cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 60
 *     wire department names padded across 23 unique departments
 *     (`'Account Executives'`, `'Accounting'`, `'CFO :
 *     Accounting'`, `'CFO : Deal Desk and Sales Planning'`,
 *     `'CFO : Financial Planning'`, `'Corporate Marketing'`,
 *     `'Customer Success : CSA'`, `'Customer Success : TSM'`,
 *     plus 15 others — clean multi-token forms with internal
 *     whitespace and **`:` separator-token convention** — first
 *     cohort observation of `':'`-separated functional sub-
 *     department naming under D-11). **Forty-eighth cohort
 *     plugin** with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Amplitude';
const ID_PREFIX = 'amplitude-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'amplitude', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.AMPLITUDE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AmplitudeService implements IScraper {
  private readonly logger = new Logger(AmplitudeService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Amplitude');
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
      this.logger.log(`Amplitude: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.AMPLITUDE;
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

    this.logger.log(`Amplitude: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
