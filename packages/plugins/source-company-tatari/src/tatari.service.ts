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
 * Tatari, Inc. (Tatari.tv) — operator of the **dominant
 * streaming-and-linear-TV connected-attribution advertising-
 * analytics platform pioneered around the cross-channel
 * incremental-lift / unique-reach measurement data model**
 * (founded by Sarah Bichara, Philip Inghelbrecht, and Brad
 * Geving in 2016 in San Francisco, California; raised ~$45M
 * Series C in March 2022 led by Battery Ventures and Amplify
 * Partners at peak ~$215M valuation; ships Tatari for Linear
 * TV (national-and-spot-cable buying / planning / measurement),
 * Tatari for Streaming TV (CTV / OTT premium-supply
 * attribution), Tatari for Brand-Performance (TV-driven KPI
 * optimisation), and Tatari Audio (podcast-and-streaming-
 * audio incremental-lift attribution) across the streaming-
 * TV / connected-TV / linear-TV-as-a-service segment —
 * alongside competitors LiveRamp, iSpot.tv, VideoAmp, Innovid,
 * Comscore, and Nielsen — with a hybrid distributed workforce
 * concentrated across San Francisco (HQ), New York, and
 * Remote across the United States) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `tatari` (case-symmetric with the wire `company_name
 * === 'Tatari'`; see Spec 173 § 10 D-09).
 *
 * **One D-09 sub-axis deviation from the SimpliSafe (Spec 171)
 * template** — SimpliSafe D-09 carries TWO-cap PascalCase
 * caps-at-0/6 (`'SimpliSafe'` 10 bytes), whereas Tatari D-09
 * carries case-symmetric bare-brand (`'Tatari'` 6 bytes). The
 * trim semantics remain unchanged. **Fifty-first near-clean
 * re-spin** in run-history.
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/tatari/jobs/<id>`.
 *     **Seventy-fourth** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-twenty-ninth** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Tatari'` byte-for-byte (6 bytes —
 *     fully clean, case-symmetric with the lowercase 6-byte
 *     slug `tatari`). **One-hundred-and-twentieth cohort
 *     plugin to omit D-09**.
 *
 *   4. **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     3 of 52 wire titles in the run-383 probe carry trailing
 *     ASCII-space padding (~5.8 % pad rate, all trailing-only
 *     — `'Data Science Analyst '` repeated across three
 *     listings). **Seventy-ninth cohort plugin to apply D-10**.
 *
 *   5. **D-11 — fully-clean department pass-through.** 0 of 7
 *     unique wire department names padded (`'Client
 *     Development'`, `'Client Services'`, `'Data Science'`,
 *     `'Engineering'`, `'Marketing'`, `'Media Buying'`,
 *     `'Product Management'` — clean multi-token forms with
 *     internal whitespace). Pass-through preserves byte-for-
 *     byte. **One-hundred-and-third cohort plugin** with
 *     fully-clean department pass-through.
 */
const COMPANY_NAME = 'Tatari';
const ID_PREFIX = 'tatari-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'tatari', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.TATARI,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class TatariService implements IScraper {
  private readonly logger = new Logger(TatariService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Tatari');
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
      this.logger.log(`Tatari: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.TATARI;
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

    this.logger.log(`Tatari: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
