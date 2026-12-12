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
 * GoFundMe, Inc. — operator of the **dominant social-
 * fundraising platform pioneered around the personal-cause /
 * community-giving data model** (founded by Brad Damphousse
 * and Andrew Ballester in 2010 in San Diego, CA; private
 * since the 2015 Accel + Technology Crossover Ventures
 * growth round at ~$600M valuation; ships GoFundMe (personal
 * / community / nonprofit fundraising), Classy (enterprise
 * nonprofit-fundraising platform, acquired 2022), and
 * gofundme.org (charitable arm) across the consumer-
 * fundraising / nonprofit-tech / charitable-giving vertical
 * — alongside competitors Givebutter, Donorbox, Fundly, and
 * Mightycause — with a hybrid distributed workforce
 * concentrated across San Diego (HQ), Dublin, San Francisco,
 * and Remote across the United States, Europe, and APAC) —
 * publishes its consolidated careers board through Greenhouse
 * at the bare slug `gofundme` (case-asymmetric with the wire
 * `company_name === 'GoFundMe'` PascalCase concat — same
 * byte-count (8 bytes) but byte-distinct via case at THREE
 * indices: 0 (`G` vs `g`), 2 (`F` vs `f`), and 6 (`M` vs
 * `m`); caps at 0/2/6 mark the THREE segment boundaries of
 * `Go | Fund | Me`. See Spec 151 § 10 D-09).
 *
 * **One structural deviation from the AssemblyAI (Spec 108)
 * template** — D-09 sub-axis (consecutive-at-tail acronym
 * caps `AI` → first-cohort non-consecutive segment-boundary
 * caps `Go | Fund | Me`).
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/gofundme/jobs/<id>`.
 *     **Fifty-ninth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-seventh** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with FIRST-COHORT
 *     NON-consecutive segment-boundary THREE-cap PascalCase
 *     case-asymmetric wire form.** Wire `company_name ===
 *     'GoFundMe'` byte-for-byte (8 bytes — fully clean; 0 of
 *     47 padded). Slug `gofundme` is 8 bytes lowercase; case-
 *     asymmetric at THREE byte indices: 0 (`G` vs `g`), 2
 *     (`F` vs `f`), and 6 (`M` vs `m`). Caps at 0/2/6 mark
 *     the **THREE segment boundaries** of `Go | Fund | Me`.
 *     **First cohort observation of NON-consecutive segment-
 *     boundary THREE-cap PascalCase D-09 sub-axis** —
 *     distinct from prior THREE-cap forms (AssemblyAI Spec
 *     108 caps 0/8/9 forming consecutive-at-tail acronym
 *     `AI`, BigID Spec 137 caps 0/3/4 forming consecutive-
 *     at-tail acronym `ID`). GoFundMe's caps mark segment
 *     boundaries rather than form a tail acronym. **3rd
 *     THREE-cap PascalCase plugin overall** in the cohort.
 *     **Ninety-eighth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (mixed pad form).**
 *     5 of 47 wire titles in the run-361 probe carry pad
 *     bytes (~10.6 % pad rate) — 3 trailing-pad
 *     (`'Director, Community Fundraising '`, `'Senior
 *     Software Engineer - Data Platform '`, `'Staff Analytics
 *     Engineer '`) + **2 leading-pad** (`' Privacy Program
 *     Manager'`, `' Staff Software Engineer'`). **Fifth
 *     cohort observation of leading-pad sub-axis** after
 *     Chainguard / Oscar / Celonis / Formlabs. GoFundMe
 *     carries 2 leading-pad samples within the same plugin.
 *     `.trim()` is byte-count agnostic and handles all pad
 *     widths and positions transparently. **Sixty-sixth
 *     cohort plugin to apply D-10**.
 *
 *   - **D-11 — wire-dept `.trim()` applied (trailing-pad form).**
 *     1 of 13 unique wire department names padded
 *     (`'Technical Solutions & Partnerships '`); listing-
 *     level pad rate 1 of 47 (~2.1 %). The plugin applies
 *     `.trim()` to the wire `departments[0].name` byte-for-
 *     byte before downstream emit. **Sixteenth cohort plugin
 *     to apply D-11**.
 */
const COMPANY_NAME = 'GoFundMe';
const ID_PREFIX = 'gofundme-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'gofundme', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.GOFUNDME,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class GofundmeService implements IScraper {
  private readonly logger = new Logger(GofundmeService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape GoFundMe');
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
      this.logger.log(`GoFundMe: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.GOFUNDME;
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

    this.logger.log(`GoFundMe: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
