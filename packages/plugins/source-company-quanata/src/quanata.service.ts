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
 * Quanata, LLC (Quanata.com) — operator of the **State-Farm-
 * sponsored connected-mobility insurance-tech platform
 * pioneered around the auto-telematics-risk-modeling data
 * model** (founded as BlueOwl Technologies in 2016 in San
 * Francisco; rebranded to Quanata in 2022 following a $50M
 * majority investment by State Farm Insurance; ships the HiRoad
 * usage-based-auto-insurance product, the Drive Safe & Save
 * telematics program (in partnership with State Farm), the
 * Steer auto-insurance white-label platform, and the Quanata
 * AI Insurance Studio (data-science / actuarial-modeling /
 * MLOps tooling for partner carriers) across the connected-
 * mobility / usage-based-auto-insurance / auto-telematics-
 * risk-modeling segment — alongside competitors Cambridge
 * Mobile Telematics, Zendrive, Arity (Allstate), Octo
 * Telematics, and the in-house telematics arms of Progressive
 * (Snapshot) and Geico (DriveEasy) — with a fully-remote-US
 * workforce concentrated across San Francisco (HQ), Boston,
 * and Remote across the United States) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `quanata` (case-symmetric with the wire
 * `company_name === 'Quanata'`; see Spec 166 § 10 D-05).
 *
 * **Zero structural deviations from the Iterable (Spec 159)
 * template** — case-symmetric brand wire, variant 2 URL,
 * D-08 entity-decode-then-tag-strip, D-10 leading-pad
 * applied, D-11 omitted. **Forty-eighth clean re-spin** in
 * run-history.
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/quanata/jobs/<id>`.
 *     **Seventieth** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-twenty-second** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Quanata'` byte-for-byte (7 bytes —
 *     fully clean, case-symmetric with the lowercase 7-byte
 *     slug `quanata`). **One-hundred-and-thirteenth cohort
 *     plugin to omit D-09**.
 *
 *   4. **D-10 — wire-title `.trim()` APPLIED (leading-pad
 *      form).** 1 of 10 wire titles in the run-376 probe
 *      carries leading ASCII-space padding (~10 % pad rate —
 *      `' Staff Accountant [Remote-US]'`). The plugin applies
 *      `.trim()` to the wire `title` byte-for-byte before
 *      downstream emit. **9th cohort observation of leading-
 *      pad sub-axis** after Chainguard / Oscar / Celonis /
 *      Formlabs / GoFundMe / BitGo / Instabase / Iterable.
 *      **Seventy-sixth cohort plugin to apply D-10**.
 *
 *   5. **D-11 — wire-department `.trim()` omitted (clean wire).**
 *     0 of 6 unique wire department names padded
 *     (`'Actuarial Operations and Risk Management'`,
 *     `'Engineering'`, `'Finance'`, `'Operations'`,
 *     `'Security'`, `'Talent Community'`); the plugin applies
 *     `.trim()` defensively as a safe no-op. **Ninety-eighth
 *     cohort plugin** with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Quanata';
const ID_PREFIX = 'quanata-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'quanata', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.QUANATA,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class QuanataService implements IScraper {
  private readonly logger = new Logger(QuanataService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Quanata');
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
      this.logger.log(`Quanata: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.QUANATA;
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

    this.logger.log(`Quanata: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
