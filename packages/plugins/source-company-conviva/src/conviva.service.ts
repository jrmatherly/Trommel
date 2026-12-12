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
 * Conviva, Inc. — operator of the **dominant cross-screen
 * video streaming-quality measurement and analytics platform
 * pioneered around the longitudinal-streaming-telemetry data
 * model** (founded by Hui Zhang in 2006 in Foster City, CA;
 * private since the 2007 NEA + 2009 Foundation Capital + 2018
 * PE-led recapitalisation; ships Conviva Sensor (client-side
 * video QoE/QoS instrumentation), Stream Sensor (server-side
 * streaming-pipeline telemetry), Operations & Marketing
 * Intelligence (real-time engagement / churn dashboards), and
 * Conviva Touchstone (state-aware experience-quality
 * benchmarking) across the streaming-media-analytics / video-
 * QoE / OTT-operations vertical — alongside competitors NPAW
 * (formerly NicePeopleAtWork), Mux, Datazoom, and Streaming
 * Video Alliance — with a hybrid distributed workforce
 * concentrated across Foster City CA (HQ), London, Bangalore,
 * and Remote across the United States, Europe, and India) —
 * publishes its consolidated careers board through Greenhouse
 * at the bare slug `conviva` (case-symmetric with the wire
 * `company_name === 'Conviva'`; see Spec 142 § 10 D-09).
 *
 * **One structural deviation from the Lookout (Spec 083)
 * template** — D-04 sub-axis (variant 20 query-only-id with
 * `-post` suffix → variant 37 dual-id with bare singular-leaf
 * path).
 *
 *   - **D-04 — wire-shape variant 37 (`www.`-prefixed brand-
 *     domain singular-leaf path-id dual-id — first cohort
 *     observation).** Conviva publishes `absolute_url` on
 *     `https://www.conviva.com/careers/job/<id>?gh_jid=<id>`
 *     — HTTPS + `www.`-prefixed brand-domain + `/careers/job/<id>`
 *     (singular leaf with id-in-path) + dual-id (path-id +
 *     query-id). **Sister to variant 19** (Klaviyo / Fivetran /
 *     Amplitude) by `www.`-prefix and singular-leaf base form;
 *     **sister to variant 28** (SoFi) by singular-leaf + id-
 *     in-path + dual-id form. Distinct from both by combining
 *     all three shape elements (www-prefix + singular-leaf +
 *     path-id + dual-id) for the first time. **First** plugin
 *     in the cohort to use **wire-shape variant 37** — the
 *     **fortieth distinct wire-shape variant** in the company-
 *     direct cohort.
 *
 *     The plugin emits `listing.absolute_url` byte-for-byte.
 *     The **fallback** `jobUrl` constructor defaults to the
 *     canonical Greenhouse **variant-2** form
 *     `https://job-boards.greenhouse.io/conviva/jobs/<id>`
 *     rather than reconstructing the vanity-domain shape
 *     (same defence-in-depth strategy as ClassPass / Epic
 *     Games / Lookout / SoFi).
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Ninety-eighth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Conviva'` byte-for-byte (7 bytes —
 *     fully clean, case-symmetric with the lowercase 7-byte
 *     slug `conviva` after casefold). 0 of 9 padded.
 *     **Eighty-ninth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 9 wire
 *     titles in the run-352 probe carry pad bytes. The plugin
 *     emits `listing.title` byte-for-byte without a `.trim()`.
 *     **Twenty-seventh cohort plugin to omit D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 9
 *     wire department names padded across 5 unique departments
 *     (`'Customer Support'`, `'Finance'`, `'Product Management'`,
 *     `'Sales'`, `'Technical Solutions'` — clean multi-token
 *     forms with internal whitespace). Pass-through preserves
 *     byte-for-byte. **Seventy-ninth cohort plugin** with
 *     fully-clean department pass-through.
 */
const COMPANY_NAME = 'Conviva';
const ID_PREFIX = 'conviva-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'conviva', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CONVIVA,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ConvivaService implements IScraper {
  private readonly logger = new Logger(ConvivaService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Conviva');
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
      this.logger.log(`Conviva: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CONVIVA;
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

    this.logger.log(`Conviva: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
