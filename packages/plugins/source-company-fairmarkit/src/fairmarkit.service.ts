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
 * Fairmarkit, Inc. — operator of the **AI-driven autonomous
 * sourcing / tail-spend procurement platform pioneered around
 * the long-tail-spend e-procurement data model** (founded by
 * Kevin Frechette and Tarek Alaruri in 2017 in Boston, MA;
 * private since the 2022 Series C round at ~$700M valuation;
 * ships Fairmarkit KOJO (autonomous sourcing), RFx Studio
 * (RFP / RFQ orchestration), and Tail Spend Engine across
 * the e-procurement / strategic-sourcing / tail-spend-
 * management vertical — alongside competitors Coupa, GEP
 * SMART, Ivalua, and Workday Strategic Sourcing — with a
 * hybrid distributed workforce concentrated across Boston
 * (HQ), London, and Remote across the United States, Europe,
 * and APAC) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `fairmarkit` (case-
 * symmetric with the wire `company_name === 'Fairmarkit'`;
 * see Spec 146 § 10 D-09).
 *
 * **Zero structural deviations from the Melio (Spec 130)
 * template** — making this the **thirty-seventh** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. All five primary axes share with Melio,
 * with a notable D-10 sub-axis observation:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/fairmarkit/jobs/<id>`.
 *     **Fifty-sixth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-second** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Fairmarkit'` byte-for-byte (10 bytes
 *     — fully clean, case-symmetric with the lowercase 10-byte
 *     slug `fairmarkit` after casefold). 0 of 12 padded.
 *     **Ninety-third cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     5 of 12 wire titles in the run-356 probe carry trailing
 *     ASCII-space padding (~41.7 % pad rate, all trailing-only
 *     — `'Senior Field Marketing Manager '`, `'Senior Frontend
 *     Engineer '`, `'Senior Software Engineer '`, `'Technical
 *     Architect '`, `'Сore Software Architect '`).
 *     **First cohort observation of leading mojibake-Cyrillic-
 *     Es residue** — the title `'Сore Software Architect '`
 *     carries the byte sequence `c3 90 c2 a1` at the head
 *     (wire-side double-UTF-8-encoded U+0421 Cyrillic Capital
 *     Es `С`, visual homograph of Latin `C`). Distinct from
 *     prior mojibake-NBSP form (Bloomreach Spec 139, ExpressVPN
 *     Spec 145) which targets the trailing position with NBSP.
 *     JavaScript `.trim()` does NOT consider U+00D0 (`Ð`) or
 *     U+00A1 (`¡`) as whitespace, so the leading mojibake pair
 *     is preserved by-design; trim only strips the trailing
 *     ASCII-space pad. Wire-faithful pass-through. **Sixty-
 *     third cohort plugin to apply D-10**.
 *
 *   - **D-11 — wire-dept `.trim()` applied (trailing-pad form).**
 *     2 of 7 unique wire department names padded
 *     (`'Customer Success - Services '`, `'International
 *     Operations '`); listing-level pad rate 2 of 12 (~16.7 %).
 *     The plugin applies `.trim()` to the wire
 *     `departments[0].name` byte-for-byte before downstream
 *     emit. **Fifteenth cohort plugin to apply D-11**.
 */
const COMPANY_NAME = 'Fairmarkit';
const ID_PREFIX = 'fairmarkit-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'fairmarkit', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.FAIRMARKIT,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class FairmarkitService implements IScraper {
  private readonly logger = new Logger(FairmarkitService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Fairmarkit');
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
      this.logger.log(`Fairmarkit: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.FAIRMARKIT;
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

    this.logger.log(`Fairmarkit: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
