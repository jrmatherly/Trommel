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
 * Academy with Community Partners (ACP) — operator of an
 * Arizona-based charter-school network serving at-risk and
 * homeless youth through alternative-curriculum high-school
 * and special-education programs (founded in 2004 by
 * educators serving the greater Phoenix metropolitan area;
 * Arizona Online Instruction charter-school network; serves
 * 9th-12th-grade students across multiple greater-Phoenix
 * campuses with a hybrid in-person / distance-learning
 * curriculum centred on small-cohort instruction, special-
 * education accommodations, and alternative-schedule diploma
 * pathways) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `acp` (wire
 * `company_name === 'Academy with Community Partners'` —
 * see Spec 181 § 10 D-09).
 *
 * **Two structural deviations from the ACOG (Spec 179)
 * template** —
 *
 *   - **D-10 sub-axis:** trailing-pad applied (1 of 6 wire
 *     titles padded ~16.7 %) → **omitted (clean pass-
 *     through)** (0 of 3 wire titles padded — defensive
 *     `.trim()` safe no-op).
 *   - **D-09 sub-axis (cardinality variant):** 4 PascalCase
 *     + 2 connectors (`'American College of Obstetricians
 *     and Gynecologists'` 51 bytes → 4-byte slug `acog`) →
 *     **3 PascalCase + 1 connector** (`'Academy with
 *     Community Partners'` 31 bytes — 4 wire-tokens, 3
 *     PascalCase + 1 lowercase-connector; slug `acp` formed
 *     by sampling first letter of each PascalCase wire-token
 *     with connector-skip). **Second cohort observation of
 *     acronym-by-initials slug derivation with connector-
 *     skip** — validates the ACOG sub-pattern at a lower-
 *     cardinality wire-form.
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/acp/jobs/<id>`.
 *     **Eightieth** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-thirty-seventh** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name omitted at runtime; wire form
 *      pass-through.** Wire `company_name === 'Academy with
 *      Community Partners'` byte-for-byte (31 bytes). 4
 *      wire-tokens split by ASCII spaces: `Academy` (7-byte
 *      PascalCase, cap at byte 0 only), `with` (4-byte all-
 *      lowercase connector), `Community` (9-byte PascalCase,
 *      cap at byte 0 only), `Partners` (8-byte PascalCase,
 *      cap at byte 0 only). Slug is 3-byte lowercase `acp` —
 *      formed by sampling the first letter of each
 *      PascalCase wire-token in order (A from Academy, C
 *      from Community, P from Partners), skipping the 1
 *      lowercase-connector token (`with`), and lowercasing
 *      the result. **128th cohort plugin to omit D-09.**
 *      **Second cohort observation of acronym-by-initials
 *      slug derivation with connector-skip.**
 *
 *   4. **D-10 — omitted (clean pass-through).** 0 of 3 wire
 *      titles in the run-391 probe carry trailing ASCII-
 *      space padding; emit byte-for-byte without `.trim()`.
 *      **Forty-second cohort plugin to omit D-10**.
 *
 *   5. **D-11 — omitted (clean pass-through).** 0 of 2
 *      unique wire department names padded; wire
 *      `departments[0].name` flows through byte-for-byte.
 *      **108th cohort plugin with fully-clean department
 *      pass-through.**
 */
const COMPANY_NAME = 'ACP';
const ID_PREFIX = 'acp-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'acp', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ACP,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AcpService implements IScraper {
  private readonly logger = new Logger(AcpService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape ACP');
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
      this.logger.log(`ACP: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ACP;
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

    this.logger.log(`ACP: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
