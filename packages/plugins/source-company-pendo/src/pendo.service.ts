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
 * Pendo, Inc. (Pendo.io) — operator of the **dominant product-
 * analytics + in-app guidance platform pioneered around the
 * product-led-growth-as-a-service data model** (founded by
 * Todd Olson, Eric Boduch, Erik Troan, and Rahul Jain in 2013
 * in Raleigh, North Carolina; raised ~$356M across rounds at
 * peak ~$2.6B valuation in October 2021 led by Thoma Bravo
 * and Sapphire Ventures; ships Pendo Product Analytics
 * (Insights), Guides + Onboarding (in-app walkthroughs),
 * Feedback (in-app voting / NPS), Roadmaps, and Mobile /
 * Replay across the product-analytics / in-app-guidance /
 * digital-adoption-platform segment — alongside competitors
 * Amplitude, Mixpanel, Heap, Gainsight PX, WalkMe, Whatfix,
 * and LogRocket — with a hybrid distributed workforce
 * concentrated across Raleigh (HQ), New York, Tel Aviv, San
 * Francisco, London, Tokyo, and Remote across the United
 * States, Israel, the United Kingdom, the European Union,
 * and Japan) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `pendo` (case-symmetric
 * with the wire `company_name === 'Pendo'`; see Spec 118 § 10
 * D-05).
 *
 * **Zero structural deviations from the Coursera (Spec 068)
 * template** — making this the **twenty-second** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. All five primary axes share with Coursera:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/pendo/jobs/<id>`.
 *     **Thirty-eighth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Seventy-fourth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Pendo'` byte-for-byte (5 bytes —
 *     fully clean, case-symmetric with the lowercase 5-byte
 *     slug `pendo`). **Sixty-fifth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 18 wire
 *     titles in the run-328 probe carry trailing pad bytes;
 *     the plugin emits `listing.title` byte-for-byte without a
 *     `.trim()`. **Twenty-second cohort plugin to omit D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 18
 *     wire department names padded across 7 unique departments
 *     (`'Brand Marketing'`, `'Commercial'`, `'Engineering
 *     Operations'`, `'Enterprise'`, `'Field Marketing'`,
 *     `'Finance'`, `'Product Marketing'` — clean multi-token
 *     forms with internal whitespace). **Fifty-ninth cohort
 *     plugin** with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Pendo';
const ID_PREFIX = 'pendo-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'pendo', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.PENDO,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class PendoService implements IScraper {
  private readonly logger = new Logger(PendoService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Pendo');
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
      this.logger.log(`Pendo: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.PENDO;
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

    this.logger.log(`Pendo: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
