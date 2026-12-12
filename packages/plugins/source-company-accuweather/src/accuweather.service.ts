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
 * AccuWeather, Inc. — operator of the **dominant private-
 * sector global weather-forecasting and severe-weather-
 * warning service** providing minute-by-minute hyperlocal
 * forecasts, AccuWeather MinuteCast®, RealFeel® proprietary
 * apparent-temperature index, and global storm-warning
 * telemetry (founded by Joel N. Myers in 1962 in State
 * College, Pennsylvania; privately held; serves over half
 * of the Fortune 500 companies plus thousands of business
 * and government clients across enterprise weather solutions,
 * broadcast media partnerships, digital ad inventory, and
 * consumer mobile / web properties; ships AccuWeather for
 * Business (enterprise-tier custom forecasts + severe-
 * weather alerts), AccuWeather Network (24/7 weather
 * television channel), AccuWeather.com (consumer web +
 * mobile), and AccuWeather MinuteCast® / RealFeel®
 * proprietary forecast products across the global private-
 * sector weather-services segment — alongside competitors
 * The Weather Company / IBM Weather, Tomorrow.io, DTN,
 * Météo-France, Met Office, and StormGeo — with a hybrid
 * distributed workforce concentrated across State College,
 * PA (HQ), Wichita, KS (broadcast), Birmingham, AL (radar /
 * forecast operations), New York, NY (sales / media), and
 * Remote across the United States) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `accuweather` (wire `company_name === 'AccuWeather
 * Careers'` — see Spec 175 § 10 D-09).
 *
 * **Two structural deviations from the Tatari (Spec 173)
 * template** —
 *
 *   - **D-09 sub-axis:** case-symmetric bare-brand
 *     `'Tatari'` → **simultaneous TWO-cap PascalCase + slug-
 *     truncation** `'AccuWeather Careers'`. **First cohort
 *     observation of TWO-cap PascalCase + slug-truncation
 *     co-occurring in the same wire `company_name`.**
 *   - **D-11 sub-axis:** clean pass-through → **trailing-pad
 *     applied** (2 of 15 unique departments padded —
 *     `'Facilities '`, `'Information Systems '`).
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/accuweather/jobs/<id>`.
 *     **Seventy-fifth** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-thirty-first** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name omitted at runtime; wire form
 *     pass-through.** Wire `company_name === 'AccuWeather
 *     Careers'` byte-for-byte (19 bytes). First wire token
 *     `AccuWeather` 11 bytes carries TWO-cap PascalCase
 *     case-asymmetry at byte indices 0 (`A` vs `a`) and 4
 *     (`W` vs `w`) vs lowercase 11-byte slug `accuweather`;
 *     wire drops 1 trailing token `Careers`. **9th cohort
 *     plugin with TWO-cap PascalCase D-09 sub-axis** and
 *     **6th cohort observation of slug-truncation D-09 sub-
 *     axis** (new shortest non-zero token-truncation factor:
 *     1 token dropped). **First cohort observation of TWO-
 *     cap PascalCase + slug-truncation co-occurring in the
 *     same wire `company_name`.**
 *
 *   4. **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     7 of 30 wire titles in the run-385 probe carry
 *     trailing ASCII-space padding (~23.3 % pad rate — new
 *     cohort-wide high-watermark since SimpliSafe ~14.3 %).
 *     **Eightieth cohort plugin to apply D-10**.
 *
 *   5. **D-11 — wire-department `.trim()` applied (trailing-
 *     pad form).** 2 of 15 unique wire department names
 *     padded (`'Facilities '`, `'Information Systems '`).
 *     **Twenty-first cohort plugin to apply D-11**.
 */
const COMPANY_NAME = 'AccuWeather';
const ID_PREFIX = 'accuweather-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'accuweather', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ACCUWEATHER,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AccuWeatherService implements IScraper {
  private readonly logger = new Logger(AccuWeatherService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape AccuWeather');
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
      this.logger.log(`AccuWeather: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ACCUWEATHER;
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

    this.logger.log(`AccuWeather: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
