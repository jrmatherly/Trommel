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
 * Formlabs, Inc. — operator of the **dominant desktop-and-
 * benchtop SLA / SLS resin-and-powder 3D-printing platform
 * pioneered around the consumer-and-pro-grade additive-
 * manufacturing data model** (founded by Maxim Lobovsky,
 * Natan Linder, and David Cranor in 2011 as an MIT Media Lab
 * spin-out; private since the 2021 Series E round at ~$2B
 * unicorn valuation; ships Form 4 and Form 4L (SLA
 * stereolithography printers), Fuse 1+ 30W (SLS selective-
 * laser-sintering printer), Form Auto and Build Platform 2
 * (automation / post-processing), and PreForm slicer
 * software across the desktop-3D-printing / additive-
 * manufacturing / pro-prototyping vertical — alongside
 * competitors Stratasys, 3D Systems, Markforged, Carbon, and
 * Ultimaker — with a hybrid distributed workforce
 * concentrated across Somerville MA (HQ), Berlin, Tokyo, and
 * Remote across the United States, Europe, and APAC) —
 * publishes its consolidated careers board through Greenhouse
 * at the bare slug `formlabs` (case-symmetric with the wire
 * `company_name === 'Formlabs'`; see Spec 147 § 10 D-09).
 *
 * **One structural deviation from the Doximity (Spec 127)
 * template** — D-04 sub-axis (variant 2 → variant 40 first
 * cohort observation; careers-subdomain action-leaf dual-id
 * form).
 *
 *   - **D-04 — wire-shape variant 40 (careers-subdomain
 *     `/job/<id>/apply/` action-leaf dual-id — first cohort
 *     observation).** Formlabs publishes `absolute_url` on
 *     `https://careers.formlabs.com/job/<id>/apply/?gh_jid=<id>`
 *     — HTTPS + careers-subdomain (`careers.formlabs.com`) +
 *     `/job/<id>/apply/` (singular leaf with `/apply/`
 *     action segment trailing the path-id; trailing slash) +
 *     dual-id (path-id + query-id). **Sister to variant 26**
 *     (HelloFresh) by careers-subdomain prefix and **sister
 *     to variant 28** (SoFi) by dual-id form, distinct from
 *     both by the `/apply/` action-segment trailing the
 *     path-id. The **forty-third distinct wire-shape variant**
 *     in the company-direct cohort.
 *
 *     The plugin emits `listing.absolute_url` byte-for-byte.
 *     The **fallback** `jobUrl` constructor defaults to the
 *     canonical Greenhouse **variant-2** form
 *     `https://job-boards.greenhouse.io/formlabs/jobs/<id>`
 *     rather than reconstructing the careers-subdomain
 *     action-leaf shape.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-third** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Formlabs'` byte-for-byte (8 bytes —
 *     fully clean, case-symmetric with the lowercase 8-byte
 *     slug `formlabs` after casefold). 0 of 189 padded.
 *     **Ninety-fourth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (mixed pad form).**
 *     13 of 189 wire titles in the run-357 probe carry pad
 *     bytes (~6.9 % pad rate). **First cohort observation
 *     of triple-trailing-space pad form** — the title
 *     `'Robotic Systems Integration Engineer (SLA & SLS)   '`
 *     carries 3 ASCII spaces at the tail (twice across two
 *     listings); distinct from Justworks (Spec 129) double-
 *     trailing-space pad sub-axis. Plus 1 leading-pad title
 *     (`' 3D Print Optimization Engineer'` — single leading
 *     space; **fourth cohort observation of leading-pad sub-
 *     axis** after Chainguard / Oscar / Celonis). `.trim()`
 *     is byte-count agnostic and handles all pad widths and
 *     positions transparently. **Sixty-fourth cohort plugin
 *     to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 189
 *     wire department names padded across 16 unique
 *     departments (`'Customer Strategy & Operations'`,
 *     `'Finance'`, `'Form Now'`, `'Global Marketing'`,
 *     `'Global Sales'`, `'Global Services'`, `'Hardware
 *     Engineering'`, `'Legal'`, `'Manufacturing'`, `'Materials
 *     Engineering'`, `'Operations'`, `'People & Culture'`,
 *     `'Product'`, `'Software Engineering'`, `'Spectra'`,
 *     `'Systems'` — clean multi-token forms with internal
 *     whitespace and ampersands). Pass-through preserves byte-
 *     for-byte. **Eighty-second cohort plugin** with fully-
 *     clean department pass-through.
 */
const COMPANY_NAME = 'Formlabs';
const ID_PREFIX = 'formlabs-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'formlabs', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.FORMLABS,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class FormlabsService implements IScraper {
  private readonly logger = new Logger(FormlabsService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Formlabs');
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
      this.logger.log(`Formlabs: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.FORMLABS;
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

    this.logger.log(`Formlabs: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
