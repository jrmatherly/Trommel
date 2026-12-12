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
 * Acryl Data, Inc. — operator of the **dominant managed open-
 * source metadata-platform vendor**, the corporate steward of
 * the open-source `DataHub` end-to-end data-discovery,
 * observability, and governance platform — providing a hosted
 * SaaS edition (`Acryl DataHub`), enterprise data-catalog,
 * column-and-table-level data lineage, schema-and-quality
 * monitoring, role-based access governance, business-glossary
 * curation, and developer-tooling services for global
 * enterprise customers (founded in 2020 by Swaroop Jagadish,
 * Shirshanka Das, Mars Lan and Kerem Sahin in Palo Alto,
 * California; privately-held metadata-platform vendor backed
 * by 8VC, LinkedIn, Insight Partners, and DBC Venture
 * Partners; serves enterprise customers across financial
 * services, retail, technology, and media verticals; ships
 * Acryl DataHub Cloud, DataHub Open Source, Iceberg-and-
 * Trino-aware ingestion, MCP-style metadata streaming,
 * observability assertions, and column-level lineage across
 * the enterprise data-catalog / metadata-management segment
 * — alongside peers Atlan, Collibra, Alation, Castor, and
 * data.world — with a hybrid distributed workforce
 * concentrated across Palo Alto (HQ), Europe Remote, US
 * Remote, West Coast Remote, Bengaluru, and Remote Global) —
 * publishes its consolidated careers board through Greenhouse
 * at the bare slug `acryldata` (wire
 * `company_name === 'DataHub'` — see Spec 184 § 10 D-09).
 *
 * **One structural deviation from the Acquia (Spec 182)
 * template** —
 *
 *   - **D-09 sub-axis:** case-symmetric bare-brand single-
 *     token PascalCase wire form with **slug derived byte-for-
 *     byte from wire** (Acquia: wire `'Acquia'` → slug
 *     `acquia`; lowercase-of-wire derivation) → **first cohort
 *     observation of a slug-not-derived-from-wire-company_name
 *     sub-form**: wire `company_name === 'DataHub'` 7 bytes
 *     TWO-cap PascalCase single-token (caps at bytes 0 and 4)
 *     but slug `acryldata` 9 bytes is **not** lowercase-of-
 *     wire — the slug is derived from the **corporate name**
 *     `'Acryl Data'` (10-byte case-symmetric two-token
 *     PascalCase + ASCII-space; first token `'Acryl'` 5 bytes
 *     PascalCase cap-at-0 + second token `'Data'` 4 bytes
 *     PascalCase cap-at-0 + 1 internal ASCII space stripped
 *     to yield 9-byte lowercase slug `acryldata`), while the
 *     wire emits the **product-line brand name** `'DataHub'`.
 *     First cohort observation of (a) slug-from-corporate-
 *     name + wire-as-product-brand mismatch AND (b) two-token
 *     space-strip slug derivation that the wire `company_name`
 *     does **not** participate in.
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/acryldata/jobs/<id>`.
 *     **Eighty-third** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-fortieth** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name omitted at runtime; wire form
 *      pass-through.** Wire `company_name === 'DataHub'`
 *      byte-for-byte (7 bytes, TWO-cap PascalCase single-token
 *      caps at byte 0 and byte 4). **131st cohort plugin to
 *      omit D-09.** **First cohort observation of slug-from-
 *      corporate-name + wire-as-product-brand mismatch.**
 *
 *   4. **D-10 — omitted (clean pass-through).** 0 of 9 wire
 *      titles in the run-394 probe carry trailing ASCII-space
 *      padding; emit byte-for-byte without `.trim()`.
 *      **Forty-fourth cohort plugin to omit D-10**.
 *
 *   5. **D-11 — omitted (clean pass-through).** 0 of 3 unique
 *      wire department names padded; wire
 *      `departments[0].name` flows through byte-for-byte.
 *      **111th cohort plugin with fully-clean department
 *      pass-through.**
 */
const COMPANY_NAME = 'Acryl Data';
const ID_PREFIX = 'acryldata-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'acryldata', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ACRYLDATA,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AcryldataService implements IScraper {
  private readonly logger = new Logger(AcryldataService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Acryl Data');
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
      this.logger.log(`Acryl Data: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ACRYLDATA;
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

    this.logger.log(`Acryl Data: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
