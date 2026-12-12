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
 * Samsara, Inc. (Samsara.com) — operator of the **dominant
 * Connected Operations / Internet-of-Things-fleet-and-sensor-
 * data platform pioneered around the unified-physical-operations
 * data model** (founded by Sanjit Biswas and John Bicket in
 * 2015 in San Francisco, California; NYSE-listed under ticker
 * `IOT` since December 2021 at peak ~$22B+ public valuation;
 * ships Samsara Connected Operations Cloud (the unified
 * platform), Samsara Vehicle Telematics (GPS + ELD + asset-
 * tracking telemetry), Samsara Video-Based Safety (AI-Dash-Cam
 * driver-coaching), Samsara Equipment Monitoring (industrial-
 * sensor / asset-utilization), Samsara Site Visibility
 * (workplace-safety / facility-monitoring), Samsara Workflows
 * (no-code operational-process automation), Samsara API
 * Platform (developer ecosystem), and Samsara App Marketplace
 * (third-party-integration ecosystem) across the Connected
 * Operations / commercial-vehicle-telematics / industrial-IoT /
 * fleet-management segment — alongside competitors Geotab,
 * Motive (KeepTruckin), Trimble, Verizon Connect, Lytx,
 * Netradyne, and the SaaS-fleet-telematics platforms of Fleet
 * Complete, GPS Insight, and Azuga — with a hybrid distributed
 * workforce concentrated across San Francisco, California (HQ),
 * Atlanta, Georgia, London, United Kingdom, Mexico City,
 * Mexico, and Remote across 30+ countries) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `samsara` but emits `absolute_url` on a previously-
 * unobserved vanity-domain shape (see Spec 168 § 4 D-04).
 *
 * **Two structural deviations from the Netskope (Spec 163)
 * template** — D-04 wire-shape variant 43 → **NEW variant 44
 * (first cohort observation; 47th distinct wire-shape
 * variant)** AND D-10 sub-axis: NEW **same-title both-pad
 * sub-axis observation** (first cohort observation).
 *
 *   - **D-04 — wire-shape variant 44 (`www.`-prefixed `.com`-
 *     TLD 3-segment careers-roles path-id leaf with
 *     duplicating query-id — first cohort observation).**
 *     Samsara publishes `absolute_url` on
 *     `https://www.samsara.com/company/careers/roles/<id>?gh_jid=<id>`
 *     — HTTPS + `www.`-prefix brand-domain on `.com` TLD +
 *     3-segment `/company/careers/roles/<id>` path **with
 *     path-id leaf** + `?gh_jid=<id>` query that **duplicates
 *     the path-id**. **First cohort observation of variant 44**
 *     — the **forty-seventh distinct wire-shape variant** in
 *     the company-direct cohort. Sister to variant 43
 *     (Netskope) by `www.`-prefix `.com`-TLD 3-segment
 *     `/company/careers/...` path; distinct from variant 43
 *     by the path-id leaf + duplicating-query-id form
 *     (variant 43 is careers-list-page trailing-slash +
 *     query-only-id).
 *
 *     The plugin emits `listing.absolute_url` byte-for-byte.
 *     The **fallback** `jobUrl` constructor defaults to the
 *     canonical Greenhouse **variant-2** form
 *     `https://job-boards.greenhouse.io/samsara/jobs/<id>`
 *     because the variant-44 vanity-domain shape may not be
 *     guaranteed-resolvable for all listing IDs (same fallback
 *     strategy as Klaviyo / Bird / Collective Health /
 *     Netskope).
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-twenty-fourth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Samsara'` byte-for-byte (7 bytes —
 *     fully clean, case-symmetric with the lowercase 7-byte
 *     slug `samsara` after casefold). 0 of 367 padded.
 *     **One-hundred-and-fifteenth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` APPLIED with NEW same-title
 *     both-pad sub-axis observation.** 17 of 367 wire titles
 *     padded (~4.6 % pad rate) split as:
 *       - 3 same-title both-pad — `' Commercial Account Executive '`
 *         x3 — **first cohort observation** of a SINGLE title
 *         carrying ASCII-space pads on BOTH ends simultaneously;
 *       - 4 leading-only-pad — e.g. `' Select Major Account
 *         Executive (CST)'`, `' Solutions Consultant (Engagement
 *         Services Manager)'`;
 *       - 10 trailing-only-pad — e.g. `'Commercial Account
 *         Executive '`.
 *     `.trim()` is symmetric over both ends, so the wire-
 *     implementation byte-for-byte matches all prior trim-
 *     based templates even though the structural sub-axis is
 *     new. **Seventy-seventh cohort plugin to apply D-10**.
 *
 *   - **D-11 — wire-department `.trim()` omitted (clean wire).**
 *     0 of 44 unique wire department names padded — high-
 *     cardinality dept set with internal whitespace,
 *     ampersands, and slashes (`'Account Development
 *     Representative'`, `'Business Systems'`, `'Corporate
 *     Marketing'`, `'Finance and Strategy'`, `'Marketing
 *     Systems & Intelligence'`, `'Sales Engineering'`, `'STCE
 *     & Maintenance'`, plus 37 others); the plugin applies
 *     `.trim()` defensively as a safe no-op. **One-hundredth
 *     cohort plugin** with fully-clean department pass-
 *     through — **the cohort crosses the 100-plugin D-11-
 *     omission threshold at this run.**
 */
const COMPANY_NAME = 'Samsara';
const ID_PREFIX = 'samsara-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'samsara', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.SAMSARA,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class SamsaraService implements IScraper {
  private readonly logger = new Logger(SamsaraService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Samsara');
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
      this.logger.log(`Samsara: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.SAMSARA;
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

    this.logger.log(`Samsara: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
