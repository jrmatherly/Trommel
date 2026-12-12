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
 * Starburst Data, Inc. — operator of the **dominant
 * enterprise-distribution Trino-managed-platform pioneered
 * around the SQL-federation-across-data-lakes / connect-to-
 * 50+-data-sources / Iceberg-native-query-engine data model**
 * (founded by Justin Borgman and Matt Fuller in 2017 in
 * Boston — inheriting the original Apache Drill / Presto
 * founding team of Martin Traverso, Dain Sundstrom, David
 * Phillips (creators of Presto at Facebook); raised ~$414M
 * across rounds at peak ~$3.35B valuation in February 2022
 * led by Andreessen Horowitz; ships Starburst Galaxy (managed
 * Trino SaaS), Starburst Enterprise (self-hosted Trino),
 * Starburst Stargate (cross-cluster federation), Starburst
 * Warp Speed (autonomous query acceleration), and Apache
 * Iceberg + Trino + Hive contributions across the data-
 * federation / SQL-on-data-lakes / enterprise-Trino segment —
 * alongside competitors Dremio, Snowflake, Databricks,
 * Microsoft Fabric, Google BigQuery, AWS Athena, and Tabular
 * — with a hybrid distributed workforce concentrated across
 * Boston (HQ), Warsaw (Poland), London, and Remote across
 * the United States, Poland, the United Kingdom, and the
 * European Union) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `starburst` (case-
 * symmetric with the wire `company_name === 'Starburst'`;
 * see Spec 134 § 10 D-05).
 *
 * **Zero structural deviations from the Doximity (Spec 127)
 * template** — making this the **thirty-second** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. **Run #344 closes out the eighth fresh
 * probe sweep** — Starburst is the 15th and last candidate
 * from the run-330 pool. All five primary axes share with
 * Doximity:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/starburst/jobs/<id>`.
 *     **Forty-ninth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Ninetieth** plugin to apply D-08 — **the cohort
 *     crosses the 90-plugin D-08-application threshold at
 *     this run**.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Starburst'` byte-for-byte (9 bytes —
 *     fully clean, case-symmetric with the lowercase 9-byte
 *     slug `starburst`). **Eighty-first cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     6 of 26 wire titles in the run-344 probe carry trailing
 *     ASCII-space padding (~23.1 % pad rate; e.g. `'Executive
 *     Assistant '`, `'Partner Solution Architect '`, `'Sales
 *     Development Representative '`, plus 3 others). **Fifty-
 *     fourth cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 26
 *     wire department names padded across 11 unique departments
 *     (`'Engineering'`, `'Enterprise Sales'`, `'Executive
 *     Operations'`, `'GTM'`, `'IT'`, `'Marketing'`, `'Presales'`,
 *     `'Product'`, `'Professional Services'`, `'Sales
 *     Development'`, `'Support'` — clean multi-token forms with
 *     internal whitespace). **Seventy-second cohort plugin**
 *     with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Starburst';
const ID_PREFIX = 'starburst-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'starburst', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.STARBURST,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class StarburstService implements IScraper {
  private readonly logger = new Logger(StarburstService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Starburst');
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
      this.logger.log(`Starburst: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.STARBURST;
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

    this.logger.log(`Starburst: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
