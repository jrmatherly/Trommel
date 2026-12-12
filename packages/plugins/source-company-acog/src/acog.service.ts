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
 * American College of Obstetricians and Gynecologists — operator
 * of the **dominant U.S. medical-specialty membership society
 * for obstetrics-and-gynecology clinical practice, evidence-
 * based clinical guidance, and women's-health professional
 * education** providing peer-reviewed clinical practice
 * bulletins, committee opinions, continuing medical education
 * (CME) curricula, board-certification preparation, member-
 * mobilization advocacy for women's reproductive-health policy,
 * and accredited residency-program oversight (founded as the
 * American Association of Obstetricians, Gynecologists, and
 * Abdominal Surgeons in 1888, incorporated as the American
 * College of Obstetricians and Gynecologists in 1951 in
 * Washington, DC; 501(c)(6) tax-exempt professional medical-
 * specialty membership society paired with the ACOG Foundation
 * 501(c)(3) charitable arm; serves 63 000+ ob-gyn physicians,
 * ob-gyn residents-in-training, certified nurse-midwives,
 * women's-health nurse practitioners, and allied medical
 * professionals across all 50 U.S. states plus international
 * fellow chapters; ships *Obstetrics & Gynecology* (the Green
 * Journal) flagship peer-reviewed publication, ACOG Practice
 * Bulletins, ACOG Committee Opinions, ACOG Clinical Practice
 * Guidelines, ACOG CME / MOC II / MOC IV continuing-education
 * programs, ACOG Annual Clinical & Scientific Meeting, and
 * ACOG Patient Education materials across the U.S. medical-
 * specialty membership society / women's-health clinical
 * guidance segment — alongside peer specialty societies
 * American Medical Association, American Academy of Pediatrics,
 * American Academy of Family Physicians, Society for Maternal-
 * Fetal Medicine, American Society for Reproductive Medicine,
 * American Urogynecologic Society, and Society of Gynecologic
 * Oncology — with a hybrid distributed workforce concentrated
 * across Washington, DC (HQ — 409 12th Street SW), and Remote
 * across the United States) — publishes its consolidated
 * careers board through Greenhouse at the bare slug `acog`
 * (wire `company_name === 'American College of Obstetricians
 * and Gynecologists'` — see Spec 179 § 10 D-09).
 *
 * **Two structural deviations from the ACLU (Spec 178)
 * template** —
 *
 *   - **D-09 sub-axis:** all-caps acronym + space-hyphen-
 *     space separator + multi-token suffix → first-token-
 *     only-lowercase slug-truncation (`'ACLU - National
 *     Office'` 22 bytes — 4 wire-tokens, first-token-only-
 *     lowercase, 3 trailing tokens dropped) → **acronym-by-
 *     initials slug derivation from a multi-token PascalCase
 *     + lowercase-connector wire form** (`'American College
 *     of Obstetricians and Gynecologists'` 51 bytes — 6
 *     wire-tokens split by ASCII spaces: 4 PascalCase
 *     (`American`, `College`, `Obstetricians`,
 *     `Gynecologists`) + 2 all-lowercase connectors (`of`,
 *     `and`); slug `acog` formed by sampling the first
 *     letter of each PascalCase wire-token in order,
 *     skipping the 2 lowercase-connector tokens, all
 *     lowercased). **First cohort observation of (a)
 *     acronym-by-initials slug derivation from a multi-
 *     token wire form (no single wire-token contains the
 *     slug as a substring) AND (b) all-lowercase connector-
 *     token skip in slug derivation.**
 *   - **D-11 sub-axis:** trailing-pad applied (1 of 14
 *     unique departments padded) → **clean pass-through** (0
 *     of 6 unique departments padded; wire `departments[0]
 *     .name` flows through byte-for-byte).
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/acog/jobs/<id>`.
 *     **Seventy-eighth** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-thirty-fifth** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name omitted at runtime; wire form
 *     pass-through.** Wire `company_name === 'American
 *     College of Obstetricians and Gynecologists'` byte-for-
 *     byte (51 bytes). 6 wire-tokens split by ASCII spaces:
 *     `American` (8-byte PascalCase, cap at byte 0 only),
 *     `College` (7-byte PascalCase, cap at byte 0 only),
 *     `of` (2-byte all-lowercase connector), `Obstetricians`
 *     (13-byte PascalCase, cap at byte 0 only), `and`
 *     (3-byte all-lowercase connector), `Gynecologists`
 *     (13-byte PascalCase, cap at byte 0 only). Slug is
 *     4-byte lowercase `acog` — formed by sampling the
 *     first letter of each PascalCase wire-token in order
 *     (A from American, C from College, O from
 *     Obstetricians, G from Gynecologists), skipping the 2
 *     all-lowercase connector tokens, and lowercasing the
 *     result. **126th cohort plugin to omit D-09.** **First
 *     cohort observation of (a) acronym-by-initials slug
 *     derivation from a multi-token wire form (no single
 *     wire-token contains the slug as a substring) AND (b)
 *     all-lowercase connector-token skip in slug
 *     derivation.**
 *
 *   4. **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     1 of 6 wire titles in the run-389 probe carries
 *     trailing ASCII-space padding (~16.7 % pad rate).
 *     **Eighty-second cohort plugin to apply D-10**.
 *
 *   5. **D-11 — omitted (clean pass-through).** 0 of 6
 *     unique wire department names padded; wire
 *     `departments[0].name` flows through byte-for-byte.
 *     **106th cohort plugin with fully-clean department
 *     pass-through.**
 */
const COMPANY_NAME = 'ACOG';
const ID_PREFIX = 'acog-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'acog', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ACOG,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AcogService implements IScraper {
  private readonly logger = new Logger(AcogService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape ACOG');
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
      this.logger.log(`ACOG: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ACOG;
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

    this.logger.log(`ACOG: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
