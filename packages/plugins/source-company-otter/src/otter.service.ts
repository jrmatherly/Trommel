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
 * Otter, Inc. — operator of the **dominant food-delivery
 * infrastructure platform pioneered around the multi-tenant
 * virtual-restaurant / cloud-kitchen / unified-POS data model**
 * (founded by Alex Canter in 2017 in Los Angeles as Ordermark;
 * rebranded to Otter in 2021; raised ~$63M across rounds at
 * peak ~$300M valuation in 2020 led by NTT DOCOMO Ventures and
 * Tiger Global Management; ships Otter Brick-and-Mortar
 * (in-store POS), Otter Central Ops (multi-location ops
 * orchestration), and Otter for Enterprise / SMB across the
 * food-delivery infrastructure / cloud-kitchen / virtual-
 * restaurant segment — alongside competitors Toast,
 * DeliveryHero, ChowNow, and Square for Restaurants — with a
 * hybrid distributed workforce concentrated across Mountain
 * View, Los Angeles, and Remote across the United States) —
 * publishes its consolidated careers board through Greenhouse
 * at the bare slug `otter` (the lowercase 5-byte slug; case-
 * symmetric with the wire `company_name === 'Otter'`; see
 * Spec 116 § 10 D-05).
 *
 * **Zero structural deviations from the Airtable (Spec 106)
 * template** — making this the **twentieth** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-
 * spin. All five primary axes share with Airtable:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/otter/jobs/<id>`.
 *     **Thirty-sixth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Seventy-second** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Otter'` byte-for-byte (5 bytes —
 *     fully clean, case-symmetric with the lowercase 5-byte
 *     slug `otter`). **Sixty-third cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     5 of 39 wire titles in the run-326 probe carry trailing
 *     ASCII-space padding (~12.8 % pad rate; e.g. `'Backend
 *     Software Engineer, Otter - Los Angeles '`). All trailing-
 *     only. **Fortieth cohort plugin to apply D-10 — the
 *     cohort crosses the 40-plugin D-10-application threshold
 *     at this run**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 39
 *     wire department names padded across 16 unique departments
 *     (`'ENG Beam'`, `'ENG Brick & Mortar'`, `'ENG Facility'`,
 *     `'ENG System of Record'`, `'Engineering Talent Network'`,
 *     `'Finance'`, `'Hardware Engineering'`, `'Otter - ENT'`,
 *     `'Otter - SMB'`, `'Otter Central Ops'`, `'PD Brick &
 *     Mortar'`, `'PM Brick & Mortar'`, plus 4 others — clean
 *     multi-token forms with internal whitespace, ampersands,
 *     and acronym prefixes). **Fifty-seventh cohort plugin**
 *     with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Otter';
const ID_PREFIX = 'otter-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'otter', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.OTTER,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class OtterService implements IScraper {
  private readonly logger = new Logger(OtterService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Otter');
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
      this.logger.log(`Otter: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.OTTER;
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

    this.logger.log(`Otter: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
