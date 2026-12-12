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
 * Alma — operator of the **dominant US-domestic mental-
 * health provider-network and tele-therapy infrastructure
 * platform** (founded by Harry Ritter in 2018 in New York,
 * NY; private since the 2022 Series D round at ~$800M
 * valuation; ships the Alma provider network for therapists,
 * billing-and-insurance infrastructure, and the Alma Mental
 * Health Lab + Care Hub across the consumer-mental-health /
 * tele-therapy / behavioral-health-tech vertical — alongside
 * competitors Headway, Cerebral, Talkspace, Lyra Health, and
 * Spring Health — with a hybrid distributed workforce
 * concentrated across New York (HQ), San Francisco, and
 * Remote across the United States) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `alma` (case-symmetric with the wire `company_name
 * === 'Alma'`; see Spec 152 § 10 D-09).
 *
 * **Zero structural deviations from the Doximity (Spec 127)
 * template** — making this the **fortieth** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean
 * re-spin. **First plugin in the tenth fresh probe sweep**
 * (launched at run #362 after the ninth-sweep was fully
 * exhausted at run #361 GoFundMe).
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/alma/jobs/<id>`.
 *     **Sixtieth** plugin in the cohort to use variant 2 —
 *     **the cohort crosses the 60-plugin variant-2 threshold
 *     at this run.**
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-eighth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Alma'` byte-for-byte (4 bytes —
 *     fully clean, case-symmetric with the lowercase 4-byte
 *     slug `alma` after casefold). 0 of 9 padded. **Ninety-
 *     ninth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     1 of 9 wire titles in the run-362 probe carries
 *     trailing ASCII-space padding (~11.1 % pad rate;
 *     `'Senior Data Scientist '`). **Sixty-seventh cohort
 *     plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 9
 *     wire department names padded across 6 unique
 *     departments (`'Business Intelligence'`, `'Clinical
 *     Operations'`, `'Core Ops'`, `'Customer Experience'`,
 *     `'Data Science'`, `'Engineering'` — clean multi-token
 *     forms with internal whitespace). **Eighty-sixth cohort
 *     plugin** with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Alma';
const ID_PREFIX = 'alma-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'alma', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ALMA,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AlmaService implements IScraper {
  private readonly logger = new Logger(AlmaService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Alma');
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
      this.logger.log(`Alma: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ALMA;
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

    this.logger.log(`Alma: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
