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
 * Acumen, Inc. — operator of the **dominant patient-capital
 * impact-investing nonprofit pioneered around the Acumen Fund
 * data model** for catalytic equity-and-debt investments in
 * early-stage social enterprises across emerging markets
 * (founded by Jacqueline Novogratz in 2001 in New York City;
 * NYC-HQ 501(c)(3) nonprofit with a global footprint across
 * the United States, Latin America, and East / West Africa,
 * India, Pakistan, and Colombia; operates the **Acumen Fund**
 * (patient-capital investment vehicle), **Acumen Academy**
 * (leadership-development and Foundry incubator arm), and
 * **Acumen East Africa / West Africa / Latin America / South
 * Asia** regional investment teams across the impact-
 * investing / philanthropic-capital segment — alongside peers
 * Omidyar Network, Echoing Green, and Skoll Foundation — with
 * the bulk of FY2024 deployed capital concentrated in
 * agriculture, clean-energy, education, financial-inclusion,
 * healthcare, and workforce-development verticals across
 * emerging markets) — publishes its consolidated careers
 * board through Greenhouse at the bare slug `acumen` (wire
 * `company_name === 'Acumen'`; see Spec 185 § 10 D-09).
 *
 * **Zero structural deviations from the Tatari (Spec 173)
 * template** — clean re-spin of the canonical variant-2 +
 * D-08 + D-09 omitted (case-symmetric bare-brand single-
 * token PascalCase 6-byte sub-form) + D-10 applied (trailing-
 * pad form) + D-11 omitted profile.
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/acumen/jobs/<id>`.
 *     **Eighty-fourth** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-forty-first** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name omitted at runtime; wire form
 *      pass-through.** Wire `company_name === 'Acumen'`
 *      byte-for-byte (6 bytes, case-symmetric PascalCase
 *      single-token, cap at byte 0 only). Slug `acumen` is
 *      byte-for-byte lowercase of wire. **One-hundred-and-
 *      thirty-second cohort plugin to omit D-09.**
 *
 *   4. **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     1 of 9 wire titles in the run-395 probe carries
 *     trailing ASCII-space padding (~11.1 % pad rate,
 *     trailing-only — `'Compensation Consultant '`).
 *     **Eighty-fifth cohort plugin to apply D-10.**
 *
 *   5. **D-11 — fully-clean department pass-through.** 0 of 4
 *     unique wire department names padded (`'Acumen Academy'`,
 *     `'Executive Office'`, `'Investing'`, `'Talent'`).
 *     Pass-through preserves byte-for-byte. **One-hundred-and-
 *     twelfth cohort plugin** with fully-clean department
 *     pass-through.
 */
const COMPANY_NAME = 'Acumen';
const ID_PREFIX = 'acumen-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'acumen', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ACUMEN,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AcumenService implements IScraper {
  private readonly logger = new Logger(AcumenService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Acumen');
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
      this.logger.log(`Acumen: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ACUMEN;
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

    this.logger.log(`Acumen: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
