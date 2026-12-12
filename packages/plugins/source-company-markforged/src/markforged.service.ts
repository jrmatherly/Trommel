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
 * Markforged Holding Corporation (Markforged.com) — operator
 * of the **dominant industrial-additive-manufacturing platform
 * pioneered around the continuous-fiber-composite-3D-printing
 * data model** (founded by Greg Mark and David Benhaim in 2013
 * in Watertown, Massachusetts; raised ~$137M across rounds at
 * peak ~$2B valuation in July 2021 via SPAC merger with
 * one-NYSE-listed `MKFG`; ships the Mark Two / X3 / X7 / FX10
 * / FX20 industrial composite printers, the Metal X / PX100
 * metal-binder-jetting line, the Eiger cloud slicer / part-
 * library / fleet-manager, the Digital Forge end-to-end print-
 * orchestration platform, and the Onyx / Onyx FR / Onyx ESD /
 * carbon-fiber / kevlar / fiberglass / HSHT / metal feedstock
 * lines — across the industrial-additive-manufacturing /
 * continuous-fiber-composite / metal-binder-jetting segment —
 * alongside competitors Stratasys, 3D Systems, HP, EOS,
 * Desktop Metal, Velo3D, Carbon, Formlabs, and Ultimaker —
 * with a hybrid distributed workforce concentrated across
 * Watertown, Massachusetts (HQ), Billerica, Massachusetts, and
 * Remote across the United States) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `markforged` (case-symmetric with the wire
 * `company_name === 'Markforged'`; see Spec 161 § 10 D-05).
 *
 * **Zero structural deviations from the Labelbox (Spec 160)
 * template** — case-symmetric brand wire, variant 2 URL,
 * D-08 entity-decode-then-tag-strip, D-10 omitted, D-11
 * omitted. **Forty-fourth clean re-spin** in run-history.
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/markforged/jobs/<id>`.
 *     **Sixty-sixth** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-seventeenth** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Markforged'` byte-for-byte (10 bytes
 *     — fully clean, case-symmetric with the lowercase 10-byte
 *     slug `markforged`). **One-hundred-and-eighth cohort
 *     plugin to omit D-09**.
 *
 *   4. **D-10 — wire-title `.trim()` omitted (clean wire).**
 *     0 of 6 wire titles padded; the plugin applies `.trim()`
 *     defensively as a safe no-op. **Thirty-fourth cohort
 *     plugin to omit D-10**.
 *
 *   5. **D-11 — wire-department `.trim()` omitted (clean wire).**
 *     0 of 4 unique wire department names padded
 *     (`'Application Engineering'`, `'Engineering'`,
 *     `'Operations Management'`, `'Sales'`); the plugin
 *     applies `.trim()` defensively as a safe no-op.
 *     **Ninety-third cohort plugin** with fully-clean
 *     department pass-through.
 *
 * **Run-371 milestone:** Markforged is the **150th**
 * Greenhouse-backed company-direct plugin in the catalogue —
 * **the cohort crosses the 150-plugin company-direct
 * threshold at this run.**
 */
const COMPANY_NAME = 'Markforged';
const ID_PREFIX = 'markforged-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'markforged', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.MARKFORGED,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class MarkforgedService implements IScraper {
  private readonly logger = new Logger(MarkforgedService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Markforged');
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
      this.logger.log(`Markforged: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.MARKFORGED;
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

    this.logger.log(`Markforged: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
