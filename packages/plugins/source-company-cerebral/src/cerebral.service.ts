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
 * Cerebral, Inc. — operator of the **dominant US-domestic
 * telehealth-mental-health platform pioneered around the
 * subscription-based virtual psychiatric / behavioural-health
 * data model** (founded by Kyle Robertson and Ho Anh in 2019 in
 * San Francisco; raised ~$462M across rounds at peak ~$4.8B
 * valuation in December 2021 led by SoftBank Vision Fund 2;
 * voluntarily exited the controlled-substance prescribing
 * segment in 2022 amid DEA scrutiny and pivoted to a non-
 * controlled-substance behavioural-health stack; ships a
 * subscription-first telepsychiatry / therapy / care-coordination
 * platform across the US-domestic mental-health segment —
 * alongside competitors Talkspace, BetterHelp, Lyra, Spring
 * Health, and Headspace Health — with a hybrid distributed
 * workforce concentrated across San Francisco (HQ), New York,
 * and Remote across the United States) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `cerebral` (the lowercase brand name; case-symmetric
 * with the wire `company_name === 'Cerebral'` — see Spec 094
 * § 10 D-05).
 *
 * **Zero structural deviations from the Adyen (Spec 090)
 * template** — making this the **tenth** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-
 * spin of a prior cohort plugin with no per-axis deviations.
 * All five primary axes share with Adyen:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse
 *     host).** `https://job-boards.greenhouse.io/cerebral/jobs/<id>`.
 *     **Twenty-fourth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Fiftieth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Cerebral'` byte-for-byte (8 bytes —
 *     fully clean; 0 of 6 padded). Case-symmetric with the
 *     lowercase 8-byte slug `cerebral`. **Forty-third cohort
 *     plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     1 of 6 wire titles in the run-304 probe carries trailing
 *     ASCII-space padding (`'Therapy Associate - Connecticut '`
 *     — ~16.7 % pad rate on a small page). Standard
 *     `String.prototype.trim()`. **Twenty-first cohort plugin
 *     to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 6
 *     wire department names padded (`'Client Support'`,
 *     `'Medical Care'`, `'Behavioral Care'` — clean multi-token
 *     forms). **Thirty-eighth cohort plugin** with fully-clean
 *     department pass-through.
 */
const COMPANY_NAME = 'Cerebral';
const ID_PREFIX = 'cerebral-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'cerebral', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CEREBRAL,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class CerebralService implements IScraper {
  private readonly logger = new Logger(CerebralService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Cerebral');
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
      this.logger.log(`Cerebral: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CEREBRAL;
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

    this.logger.log(`Cerebral: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
