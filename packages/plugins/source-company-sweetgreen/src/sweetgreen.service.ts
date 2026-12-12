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
 * Sweetgreen, Inc. — operator of the **dominant US-domestic
 * fast-casual healthy-fresh-salad chain pioneered around the
 * digital-first / ingredient-traceability data model** (founded
 * by Nicolas Jammet, Nathaniel Ru, and Jonathan Neman in 2007 as
 * a single Georgetown University storefront in Washington, DC;
 * NYSE-listed (SG) since November 2021 IPO at a $5.6B initial
 * valuation; expanded to 200+ stores across the US with the
 * Bentonville-AR-based Spyce Labs robotic-kitchen acquisition
 * (2021) automating bowl assembly; ships salads, warm-bowls,
 * plates, and beverages across the fast-casual / better-for-you
 * segment — alongside competitors Cava, Chipotle, Salata, Just
 * Salad, and Tender Greens — with a hybrid distributed corporate
 * workforce concentrated across Los Angeles (HQ since 2016
 * relocation from DC), New York, Chicago, Boston, Bentonville
 * AR, and a store-level workforce distributed across all
 * operating metro markets) — publishes its consolidated
 * careers board through Greenhouse at the bare slug `sweetgreen`
 * (the lowercase brand-name; case-symmetric AFTER trim with the
 * wire `company_name === ' sweetgreen'` 11-byte leading-space-
 * padded form — see Spec 104 § 10 D-05 / D-09).
 *
 * **Two structural deviations from the HelloFresh (Spec 097)
 * template** — D-04 wire-shape variant 29 (NEW — first cohort
 * plugin to use variant 29; careers-subdomain
 * `careers.sweetgreen.com` + root-level `/jobs/<id>` path-id +
 * query-id; sister to variant 26 with NO locale prefix); D-09
 * APPLIED with **first-cohort leading-space pad sub-axis** (vs
 * HelloFresh's omission with PascalCase byte-clean wire).
 *
 *   1. **D-04 — wire-shape variant 29 (careers-subdomain
 *      root-level `/jobs/` path-id + query-id — first cohort
 *      observation).** Sweetgreen publishes `absolute_url` on
 *      `https://careers.sweetgreen.com/jobs/<id>?gh_jid=<id>`
 *      with three sub-axes:
 *      a) **Brand-host careers-subdomain `careers.sweetgreen.com`**
 *         — same `careers.<brand-domain>` shape as variants 8
 *         (Toast `careers.toasttab.com`), 21 (Peloton
 *         `careers.onepeloton.com`), 26 (HelloFresh
 *         `careers.hellofresh.com`).
 *      b) **Root-level `/jobs/<id>` path-id (no locale prefix
 *         and no `/careers/` parent)** — distinct from variants
 *         21 (`/en/all-jobs/`), 26 (`/global/en/job/`), and 27
 *         (`/en-eu/careers/positions/`) which all carry locale
 *         segments; same root-level positioning as variant 8
 *         (Toast's `/jobs?...` query-only) but Sweetgreen adds
 *         the path-id. Plural `/jobs/` collection name (vs
 *         variants 13 Epic Games' plural `/careers/jobs/<id>`,
 *         and the various singular `/job/<id>` variants 18/19/
 *         24/26).
 *      c) **Path-id + query-id dual-id `?gh_jid=<id>`** — same
 *         dual-id form as variants 13/19/26/27/28.
 *      **First** plugin in the cohort to use **wire-shape
 *      variant 29** — the **thirty-second distinct wire-shape
 *      variant**.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte.
 *      The **fallback** `jobUrl` constructor defaults to the
 *      canonical Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/sweetgreen/jobs/<id>`.
 *
 *   2. **D-09 — wire-`company_name` `.trim()` applied with
 *      LEADING-space pad sub-axis.** All 44 wire `company_name`
 *      records carry a single leading ASCII space —
 *      `' sweetgreen'` byte-for-byte (11 bytes; trim → 10-byte
 *      `'sweetgreen'`). 100 % pad rate. Same trim-direction
 *      sub-axis as DataCamp's run-291 first-ever D-11 leading-
 *      pad observation, but on the D-09 axis. **Second cohort
 *      plugin to apply D-09** (after Fivetran's run-292 first-
 *      ever trailing-space `'Fivetran '` application) and
 *      **first cohort observation of LEADING-space D-09
 *      application**, lifting the directionality sub-axis on
 *      D-09 from a single trailing-pad form to a recurring
 *      leading-AND-trailing pattern.
 *
 * Shared with HelloFresh:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Sixtieth** plugin to apply D-08.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     3 of 44 wire titles in the run-314 probe carry trailing
 *     ASCII-space padding (~6.8 % pad rate). **Twenty-eighth
 *     cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through with
 *     STORE-LOCATION department names.** 0 of 44 wire department
 *     names padded across 39 unique department records. The
 *     departments are **store-location identifiers** (e.g.
 *     `'16th + Market'`, `'16th + Pearl'`, `'52nd + Lex'`,
 *     `'67th + Columbus'`, `'Back Bay'`, `'Bentonville'`,
 *     `'Berkeley'`) rather than functional categories — **first
 *     cohort observation of departments-as-store-locations
 *     under D-11**. **Forty-fifth cohort plugin** with fully-
 *     clean department pass-through.
 */
const COMPANY_NAME = 'sweetgreen';
const ID_PREFIX = 'sweetgreen-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'sweetgreen', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.SWEETGREEN,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class SweetgreenService implements IScraper {
  private readonly logger = new Logger(SweetgreenService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape sweetgreen');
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
      this.logger.log(`sweetgreen: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.SWEETGREEN;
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

    this.logger.log(`sweetgreen: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
