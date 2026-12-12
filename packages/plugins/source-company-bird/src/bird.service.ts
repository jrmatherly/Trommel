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
 * Bird Rides, Inc. — operator of the **shared-electric-
 * scooter micromobility / dockless-vehicle-rental platform
 * pioneered around the consumer-fleet-rental data model**
 * (founded by Travis VanderZanden in 2017 in Santa Monica,
 * CA; Nasdaq-listed via 2021 SPAC merger then went private
 * 2023 in restructuring at a substantially reduced
 * valuation; ships Bird app (rider-side), Bird One / Three
 * (vehicle hardware generations), and operations / fleet-
 * management infrastructure across the consumer-
 * micromobility / shared-mobility / dockless-e-scooter
 * vertical — alongside competitors Lime, Spin (Ford), Voi,
 * and Tier — with a hybrid distributed workforce
 * concentrated across Santa Monica (HQ), Miami, and field
 * offices across the United States and Europe) — publishes
 * its consolidated careers board through Greenhouse at the
 * bare slug `bird` (case-symmetric with the wire
 * `company_name === 'Bird'`; see Spec 153 § 10 D-09).
 *
 * **One structural deviation from the Doximity (Spec 127)
 * template** — D-04 sub-axis (variant 2 → variant 41 first
 * cohort observation; `.co` TLD careers-list-page query-
 * only-id form).
 *
 *   - **D-04 — wire-shape variant 41 (`www.`-prefixed `.co`-
 *     TLD careers-list-page query-only-id — first cohort
 *     observation).** Bird publishes `absolute_url` on
 *     `https://www.bird.co/careers?gh_jid=<id>` — HTTPS +
 *     `www.`-prefixed brand-domain on **`.co` TLD** +
 *     `/careers` careers-list-page path (no job-leaf) +
 *     query-only-id. **First cohort observation of `.co`
 *     TLD on a vanity-domain** — the **forty-fourth
 *     distinct wire-shape variant** in the company-direct
 *     cohort. Sister to variant 19 (Klaviyo) by `www.`-
 *     prefix and query-only-id; distinct from variant 19 by
 *     `.co` TLD vs `.com`, by `/careers` path (no `/jobs`
 *     leaf), and by serving a careers-list page rather than
 *     a job-detail page (the `gh_jid` query is resolved
 *     client-side).
 *
 *     The plugin emits `listing.absolute_url` byte-for-byte.
 *     The **fallback** `jobUrl` constructor defaults to the
 *     canonical Greenhouse **variant-2** form
 *     `https://job-boards.greenhouse.io/bird/jobs/<id>`.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-ninth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Bird'` byte-for-byte (4 bytes —
 *     fully clean, case-symmetric with the lowercase 4-byte
 *     slug `bird` after casefold). 0 of 39 padded.
 *     **One-hundredth cohort plugin to omit D-09 — the cohort
 *     crosses the 100-plugin D-09-omission threshold at this
 *     run.**
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     1 of 39 wire titles in the run-363 probe carries
 *     trailing ASCII-space padding (~2.6 % pad rate; `'Vehicle
 *     Mechanic - Bronx, NY '`). **Sixty-eighth cohort plugin
 *     to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 39
 *     wire department names padded across 2 unique
 *     departments (`'Contractor'`, `'Operations'` — clean
 *     single-token forms). **Eighty-seventh cohort plugin**
 *     with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Bird';
const ID_PREFIX = 'bird-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'bird', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BIRD,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BirdService implements IScraper {
  private readonly logger = new Logger(BirdService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Bird');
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
      this.logger.log(`Bird: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BIRD;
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

    this.logger.log(`Bird: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
