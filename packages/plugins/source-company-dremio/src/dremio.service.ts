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
 * Dremio Corporation — operator of the **dominant data-
 * lakehouse + open-table-format query-engine platform
 * pioneered around the SQL-on-Iceberg / Apache-Arrow-
 * acceleration / data-mesh-without-data-movement data model**
 * (founded by Tomer Shiran and Jacques Nadeau (former Apache
 * Drill PMC chair) in 2015 in Mountain View, California;
 * raised ~$415M across rounds at peak ~$2B valuation in
 * January 2022 led by Sapphire Ventures and Adams Street
 * Partners; ships Dremio Cloud (managed lakehouse), Dremio
 * Software, Dremio Sonar (SQL query engine), Dremio Arctic
 * (Apache-Iceberg catalog with Nessie git-like versioning),
 * and Apache-Iceberg + Apache-Arrow + Apache-Parquet + Apache-
 * Polaris contributions across the data-lakehouse / data-mesh
 * / SQL-on-Iceberg / open-table-format segment — alongside
 * competitors Snowflake, Databricks, Starburst (Trino),
 * Microsoft Fabric, Google BigQuery, AWS Athena, and Tabular
 * — with a hybrid distributed workforce concentrated across
 * Mountain View (HQ), Bangalore, London, Tel Aviv, and Remote
 * across the United States, India, the United Kingdom, the
 * European Union, and Israel) — publishes its consolidated
 * careers board through Greenhouse at the bare slug `dremio`
 * (case-symmetric with the wire `company_name === 'Dremio'`;
 * see Spec 128 § 10 D-05).
 *
 * **One structural deviation from the Fastly (Spec 113)
 * template** — D-04 wire-shape variant 33 (first cohort
 * plugin to use variant 33; **first cohort observation of
 * HTTPS-scheme `www.`-prefixed brand-domain `/careers/job-
 * postings/` query-only-id**). Variant 33 is sister to
 * Fastly's variant 30 (HTTPS + www + query-only-id, different
 * path: `/about/jobs/apply` vs `/careers/job-postings/`).
 * All other axes share with Fastly: D-08 entity-decode-then-
 * tag-strip, D-09 omitted with case-symmetric bare-brand
 * wire, D-10 applied (Dremio 2/12 padded ~16.7 %), D-11
 * omitted with first-cohort sentence-style catchall dept
 * observation (`'Unsure what to apply for? ...'`).
 *
 *   1. **D-04 — wire-shape variant 33 (HTTPS-scheme `www.`-
 *      prefixed brand-domain `/careers/job-postings/` query-
 *      only-id — first cohort observation).** Dremio publishes
 *      its `absolute_url` on a **previously-unobserved** shape
 *      `https://www.dremio.com/careers/job-postings/?gh_jid=<id>`
 *      with four sub-axes:
 *      a) **HTTPS scheme.**
 *      b) **`www.`-prefixed brand-domain** — same `www.`
 *         prefix as variants 16, 19, 20, 22, 30, 32.
 *      c) **`/careers/job-postings/` path** with **trailing
 *         slash** — distinct from variant 30's `/about/jobs/
 *         apply` (no trailing slash) and variant 32's
 *         `/careers/current-openings/job`.
 *      d) **Query-only id** (`?gh_jid=<id>` — single param).
 *      **First** plugin in the cohort to use **wire-shape
 *      variant 33** — the **thirty-sixth distinct wire-shape
 *      variant** in the company-direct cohort.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte;
 *      the **fallback** `jobUrl` constructor defaults to the
 *      canonical Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/dremio/jobs/<id>`.
 *
 * Shared with Fastly:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Eighty-fourth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Dremio'` byte-for-byte (6 bytes —
 *     fully clean, case-symmetric with the lowercase 6-byte
 *     slug `dremio`). **Seventy-fifth cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     2 of 12 wire titles in the run-338 probe carry trailing
 *     ASCII-space padding (~16.7 % pad rate; e.g. `'Senior
 *     Product Manager '`, `'Staff Software Engineer - Platform
 *     & Integrations '`). **Forty-eighth cohort plugin to
 *     apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through with
 *     FIRST-COHORT sentence-style catchall dept observation.**
 *     0 of 12 wire department names padded across 7 unique
 *     departments (`'Engineering'`, `'Marketing'`, `'Presales'`,
 *     `'Product'`, `'Sales'`, `'Security'`, plus 1 **sentence-
 *     style catchall**: `'Unsure what to apply for? No worries!
 *     Submit your resume here.'` — first cohort observation of
 *     a question-mark / exclamation-point bearing dept name;
 *     standard pass-through preserves byte-for-byte). **Sixty-
 *     seventh cohort plugin** with fully-clean department
 *     pass-through.
 */
const COMPANY_NAME = 'Dremio';
const ID_PREFIX = 'dremio-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'dremio', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.DREMIO,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class DremioService implements IScraper {
  private readonly logger = new Logger(DremioService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Dremio');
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
      this.logger.log(`Dremio: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.DREMIO;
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

    this.logger.log(`Dremio: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
