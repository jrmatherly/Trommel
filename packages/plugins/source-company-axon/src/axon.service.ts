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
 * Axon Enterprise, Inc. — operator of the **dominant US-
 * public-safety + connected-policing platform pioneered
 * around the TASER-conducted-energy-weapon-as-platform /
 * body-worn-camera-as-cloud-service / Evidence-com-as-DEMS
 * data model** (founded by Rick Smith and Tom Smith in 1993
 * as TASER International in Scottsdale; rebranded to Axon
 * in April 2017; public on the NASDAQ since May 2001 IPO
 * under ticker `TASR`, renamed to `AXON` in April 2017;
 * ships TASER 7 / TASER 10 (CEW conducted energy weapons),
 * Axon Body 4 (body-worn cameras), Axon Fleet 3 (in-car
 * video), Axon Records, Axon Evidence (Evidence.com DEMS),
 * Axon Justice (prosecution case-management), Axon Air
 * (drone), and Axon Skybridge (cloud-based command center)
 * — alongside competitors WatchGuard (now Motorola), Digital
 * Ally, Reveal Media, and Verint — with a hybrid distributed
 * workforce concentrated across Scottsdale (HQ), Seattle,
 * San Francisco, Boston, London, Sydney, and Remote across
 * the United States, the United Kingdom, the European Union,
 * Canada, Australia, and the Asia-Pacific region) — publishes
 * its consolidated careers board through Greenhouse at the
 * bare slug `axon` (case-symmetric with the wire `company_name
 * === 'Axon'`; see Spec 135 § 10 D-05).
 *
 * **Zero structural deviations from the Doximity (Spec 127)
 * template** — making this the **thirty-third** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. **Run #345 launches the ninth fresh probe
 * sweep**. All five primary axes share with Doximity, with
 * notable D-11 sub-axis observations:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/axon/jobs/<id>`.
 *     **Fiftieth** plugin in the cohort to use variant 2 —
 *     **the cohort crosses the 50-plugin variant-2 threshold
 *     at this run**.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Ninety-first** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Axon'` byte-for-byte (4 bytes —
 *     fully clean, case-symmetric with the lowercase 4-byte
 *     slug `axon`). **Eighty-second cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     90 of 539 wire titles in the run-345 probe carry
 *     trailing ASCII-space padding (~16.7 % pad rate, all
 *     trailing-only). **Fifty-fifth cohort plugin to apply
 *     D-10**.
 *
 *   - **D-11 — fully-clean department pass-through with two
 *     sub-axis observations.** 0 of 539 wire department names
 *     padded across 85 unique departments — but with two
 *     observability notes:
 *     a) **Second-cohort numeric-prefix-with-space dept
 *        naming convention** — all 85 follow `<numeric_code>
 *        <name>` (e.g. `'1001 Manufacturing Engineering'`).
 *        Same convention as Constant Contact (Spec 111).
 *        Distinct from Dialpad's numeric-prefix-with-hyphen
 *        (Spec 126).
 *     b) **First-cohort observation of internal-double-
 *        whitespace anomaly in dept-name field** —
 *        `'1105 SCM - Distribution &  Warehousing -
 *        Skybridge'` (2 consecutive spaces between `&` and
 *        `Warehousing`). Pass-through preserves byte-for-
 *        byte.
 *     **Seventy-third cohort plugin** with fully-clean
 *     department pass-through.
 */
const COMPANY_NAME = 'Axon';
const ID_PREFIX = 'axon-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'axon', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.AXON,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AxonService implements IScraper {
  private readonly logger = new Logger(AxonService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Axon');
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
      this.logger.log(`Axon: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.AXON;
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

    this.logger.log(`Axon: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
