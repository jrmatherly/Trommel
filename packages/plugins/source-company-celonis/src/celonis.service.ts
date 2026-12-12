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
 * Celonis SE — operator of the **dominant Process Intelligence /
 * Process Mining cloud platform** (founded by Bastian Nominacher,
 * Alexander Rinke, and Martin Klenk in 2011 in Munich, Germany;
 * private since the 2022 Series D round at ~$13B valuation;
 * ships the Celonis Process Intelligence Platform with Process
 * Mining, Object-Centric Process Mining (OCPM), Process Sphere,
 * the Celonis Studio low-code action engine, and Celonis Apps
 * for ERP / SCM / O2C / P2P / RTR — alongside competitors
 * UiPath, Microsoft Power Automate Process Mining, Software AG
 * ARIS, QPR, Signavio (now SAP), and Apromore — with a hybrid
 * distributed workforce concentrated across Munich (HQ), New
 * York City (US HQ), Amsterdam, London, Madrid, Paris, Tokyo,
 * Singapore, and Remote across the Americas / EMEA / APAC) —
 * publishes its consolidated careers board through Greenhouse
 * at the bare slug `celonis` (case-symmetric with the wire
 * `company_name === 'Celonis'`; see Spec 140 § 4).
 *
 * **Zero structural deviations from the Doximity (Spec 127)
 * template** — making this the **thirty-sixth** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. All five primary axes share with Doximity,
 * with a notable D-10 sub-axis observation:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/celonis/jobs/<id>`.
 *     **Fifty-fourth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Ninety-sixth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Celonis'` byte-for-byte (7 bytes —
 *     fully clean, case-symmetric with the lowercase 7-byte
 *     slug `celonis`). **Eighty-seventh cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (mixed leading-pad
 *     + trailing-pad form).** 26 of 188 wire titles in the
 *     run-350 probe carry padding (~13.8 % pad rate) — 23
 *     trailing-pad + 3 leading-pad in the same plugin.
 *     **Third cohort observation of leading-pad sub-axis**
 *     after Chainguard (Spec 122 — leading-only, first
 *     observation) and Oscar (Spec 133 — 1 leading + 1
 *     trailing at ~0.81 %). Celonis is the **first cohort
 *     plugin to observe leading-pad at meaningful volume**
 *     (3 leading samples). `.trim()` covers both directions
 *     transparently. **Fifty-ninth cohort plugin to apply
 *     D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 188
 *     wire department names padded across 12 unique departments
 *     (`'Sales'`, `'Sales & Partner Mgmt'`, `'Value
 *     Engineering'`, `'Business Development'`, `'Services'`,
 *     `'Engineering'`, `'Corporate'`, `'IT & Systems'`,
 *     `'Product'`, `'Ecosystem'`, `'Product Business Apps'`,
 *     `'Legal'` — clean multi-token forms with internal
 *     whitespace and ampersands). Pass-through preserves
 *     byte-for-byte. **Seventy-seventh cohort plugin** with
 *     fully-clean department pass-through.
 */
const COMPANY_NAME = 'Celonis';
const ID_PREFIX = 'celonis-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'celonis', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CELONIS,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class CelonisService implements IScraper {
  private readonly logger = new Logger(CelonisService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Celonis');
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
      this.logger.log(`Celonis: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CELONIS;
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

    this.logger.log(`Celonis: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
