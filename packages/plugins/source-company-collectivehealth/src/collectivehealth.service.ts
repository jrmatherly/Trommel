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
 * Collective Health, Inc. — operator of the **integrated
 * employer-sponsored health-benefits platform pioneered
 * around the unified-claims-and-care-navigation data model**
 * (founded by Ali Diab and Rajaie Batniji in 2013 in San
 * Francisco, CA; private since the 2024 Series F round at
 * ~$1.5B unicorn valuation; ships Collective Health Member
 * Experience (claims + navigation + care-routing), Premier
 * Partner Network (carve-out vendor marketplace), and
 * Collective Health Care Concierge across the employer-
 * health-benefits / integrated-benefits-admin / digital-
 * care-navigation vertical — alongside competitors Lyra
 * Health, Hinge Health, Carrum Health, Maven Clinic, and
 * Included Health — with a hybrid distributed workforce
 * concentrated across San Francisco (HQ), Lehi UT, and
 * Remote across the United States) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `collectivehealth` (case-asymmetric vs the wire
 * `company_name === 'Collective Health'` — two-token brand
 * with internal ASCII space at byte index 10; case-AND-
 * length-asymmetric vs the lowercase 16-byte concatenated
 * slug `collectivehealth`; see Spec 155 § 10 D-09).
 *
 * **Two structural deviations from the Cribl (Spec 143)
 * template** — D-04 sub-axis (variant 38 → variant 42 first
 * cohort observation) AND D-09 sub-axis (case-symmetric →
 * internal-whitespace asymmetric).
 *
 *   - **D-04 — wire-shape variant 42 (`jobs.` subdomain
 *     `/apply/` query-only-id — first cohort observation).**
 *     Collective Health publishes `absolute_url` on
 *     `https://jobs.collectivehealth.com/apply/?gh_jid=<id>`
 *     — HTTPS + `jobs.` subdomain prefix + `/apply/`
 *     trailing-slash leaf with NO `/careers/` ancestor +
 *     query-only-id. **First cohort observation of `jobs.`
 *     subdomain prefix** — distinct from prior `careers.`
 *     subdomain (variants 26 / 40) and `www.` brand-domain
 *     variants. The **forty-fifth distinct wire-shape
 *     variant** in the company-direct cohort.
 *
 *     The plugin emits `listing.absolute_url` byte-for-byte.
 *     The **fallback** `jobUrl` constructor defaults to the
 *     canonical Greenhouse **variant-2** form
 *     `https://job-boards.greenhouse.io/collectivehealth/jobs/<id>`.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-eleventh** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with internal-
 *     whitespace asymmetric wire form.** Wire `company_name
 *     === 'Collective Health'` byte-for-byte (17 bytes —
 *     two-token brand with internal ASCII space at byte
 *     index 10; case-AND-length-asymmetric vs the lowercase
 *     16-byte concatenated slug `collectivehealth`); 0 of 14
 *     padded. **Ninth internal-whitespace asymmetry case**
 *     in the cohort after Scale AI / Maven Clinic / Stitch
 *     Fix / New Relic / Dollar Shave Club / Misfits Market /
 *     Constant Contact / Modern Health. **One-hundred-and-
 *     second cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 14 wire
 *     titles in the run-365 probe carry pad bytes. The plugin
 *     emits `listing.title` byte-for-byte without a `.trim()`.
 *     **Thirty-first cohort plugin to omit D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 14
 *     wire department names padded across 7 unique
 *     departments (`'Client Success'`, `'Contractors'`,
 *     `'Engineering'`, `'Financial Planning & Analysis'`,
 *     `'Health Plan Operations'`, `'Legal'`, `'Marketing'`).
 *     Pass-through preserves byte-for-byte. **Eighty-ninth
 *     cohort plugin** with fully-clean department pass-
 *     through.
 */
const COMPANY_NAME = 'Collective Health';
const ID_PREFIX = 'collectivehealth-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'collectivehealth', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.COLLECTIVEHEALTH,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class CollectiveHealthService implements IScraper {
  private readonly logger = new Logger(CollectiveHealthService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Collective Health');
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
      this.logger.log(`Collective Health: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.COLLECTIVEHEALTH;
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

    this.logger.log(`Collective Health: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
