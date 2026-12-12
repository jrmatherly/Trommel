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
 * Cribl, Inc. — operator of the **dominant observability-data-
 * pipeline platform pioneered around the vendor-agnostic event-
 * routing data model** (founded by Clint Sharp, Ledion Bitincka,
 * and Dritan Bitincka in 2018 in San Francisco, CA; private
 * since the 2024 Series E round at ~$3.5B valuation; ships
 * Cribl Stream (event-routing / reduction / enrichment), Cribl
 * Edge (agent-based collection), Cribl Search (federated search
 * across SIEM / observability backends), and Cribl Lake (low-
 * cost telemetry storage) across the observability-data-
 * engineering / SIEM-augmentation / telemetry-pipeline vertical
 * — alongside competitors Splunk Edge Processor, Datadog
 * Observability Pipelines, Grafana Beyla, and OpenTelemetry
 * Collector — with a hybrid distributed workforce concentrated
 * across San Francisco (HQ), Austin, Dublin, and Remote across
 * the United States, Europe, and APAC) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `cribl` (case-symmetric with the wire `company_name ===
 * 'Cribl'` after casefold; see Spec 143 § 10 D-09).
 *
 * **One structural deviation from the Lookout (Spec 083)
 * template** — D-04 sub-axis (variant 20 query-only-id with
 * `-post` suffix → variant 38 query-only-id on `.io` TLD with
 * NO `/careers/` ancestor).
 *
 *   - **D-04 — wire-shape variant 38 (`.io`-TLD bare brand-
 *     domain `/job-detail/` query-only-id — first cohort
 *     observation).** Cribl publishes `absolute_url` on
 *     `https://cribl.io/job-detail/?gh_jid=<id>` — HTTPS +
 *     bare brand-domain on **`.io` TLD** + `/job-detail/`
 *     trailing-slash leaf with hyphen + query-only-id (no
 *     id-in-path). **First cohort observation of `.io` TLD**
 *     on a vanity-domain (all 40 prior variants used `.com`
 *     or legacy `boards.greenhouse.io` apex). **First cohort
 *     observation of NO-`/careers/` ancestor** on a vanity-
 *     domain (every prior bare-brand vanity-domain variant
 *     included `/careers/` in the path). The **forty-first
 *     distinct wire-shape variant** in the company-direct
 *     cohort.
 *
 *     The plugin emits `listing.absolute_url` byte-for-byte.
 *     The **fallback** `jobUrl` constructor defaults to the
 *     canonical Greenhouse **variant-2** form
 *     `https://job-boards.greenhouse.io/cribl/jobs/<id>`
 *     rather than reconstructing the vanity-domain shape
 *     (same defence-in-depth strategy as ClassPass / Epic
 *     Games / Lookout / Conviva).
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Ninety-ninth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Cribl'` byte-for-byte (5 bytes —
 *     fully clean, case-symmetric with the lowercase 5-byte
 *     slug `cribl` after casefold). 0 of 51 padded.
 *     **Ninetieth cohort plugin to omit D-09 — the cohort
 *     crosses the 90-plugin D-09-omission threshold at this
 *     run.**
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 51 wire
 *     titles in the run-353 probe carry pad bytes. The plugin
 *     emits `listing.title` byte-for-byte without a `.trim()`.
 *     **Twenty-eighth cohort plugin to omit D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 51
 *     wire department names padded across 9 unique departments
 *     (`'Customer Experience'`, `'Engineering'`, `'Finance'`,
 *     `'IT & Security'`, `'Marketing'`, `'Operations'`,
 *     `'People'`, `'Sales'`, `'Support'` — clean multi-token
 *     forms with internal whitespace and ampersands). Pass-
 *     through preserves byte-for-byte. **Eightieth cohort
 *     plugin** with fully-clean department pass-through —
 *     **the cohort crosses the 80-plugin D-11-omission
 *     threshold at this run**.
 */
const COMPANY_NAME = 'Cribl';
const ID_PREFIX = 'cribl-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'cribl', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CRIBL,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class CriblService implements IScraper {
  private readonly logger = new Logger(CriblService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Cribl');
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
      this.logger.log(`Cribl: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CRIBL;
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

    this.logger.log(`Cribl: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
