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
 * Acrisure Innovation — the **technology / venture-platform
 * innovation unit of Acrisure LLC** (Grand Rapids–headquartered
 * global insurance-brokerage, asset-management, real-estate
 * services, and cyber-services platform; founded 2005;
 * ~$4.3B annual revenue at FY2024; ~17,000 employees globally;
 * backed by Blackstone, BDT Capital, Guggenheim Investments,
 * and Fidelity National Financial), focused on **shipping AI-
 * and data-driven products** for the Acrisure global broker-
 * network — including data-intelligence, forward-deployed
 * delivery, and customer-success engineering teams
 * concentrated across Atlanta, GA; Austin, TX; Boston, MA;
 * and remote U.S. geographies — publishes its standalone
 * careers board through Greenhouse at the bare slug
 * `acrisureinnovation` (wire `company_name === 'Acrisure
 * Innovation'` — see Spec 183 § 10 D-09).
 *
 * **One structural deviation from the AccuWeather (Spec 175)
 * template** —
 *
 *   - **D-11 sub-axis:** AccuWeather applied D-11 (`.trim()`
 *     on department name, 2/15 unique departments padded) →
 *     **omitted** (clean pass-through, 0/4 unique departments
 *     padded).
 *
 *   The **D-10 sub-axis** further differs in **pad-position
 *   sub-form**: AccuWeather's was trailing-only; Acrisure
 *   Innovation's is the new **leading-and-trailing-mixed**
 *   sub-form (1 leading-only-pad listing + 1 leading-AND-
 *   trailing-pad listing on the same fixture). **First
 *   cohort observation of the leading-AND-trailing-pad sub-
 *   form on a single listing.**
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/acrisureinnovation/jobs/<id>`.
 *     **Eighty-second** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-thirty-ninth** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name omitted at runtime; wire form
 *      pass-through.** Wire `company_name === 'Acrisure
 *      Innovation'` byte-for-byte (19 bytes; **case-symmetric
 *      two-token PascalCase + ASCII-space + space-strip**:
 *      first token `Acrisure` 8 bytes PascalCase cap-at-0 +
 *      1 internal ASCII space + second token `Innovation`
 *      10 bytes PascalCase cap-at-0 → 18-byte lowercase slug
 *      `acrisureinnovation`). **130th cohort plugin to omit
 *      D-09.**
 *
 *   4. **D-10 — applied (`.trim()` on title; MIXED leading-
 *      only + leading-and-trailing sub-form).** 2 of 15 wire
 *      titles in the run-393 probe carry ASCII-space padding
 *      (~13.3 %): 1 leading-only-pad observation
 *      (`' Forward Deployed (Echo)- Atlanta, GA'`) + 1
 *      leading-AND-trailing-pad observation
 *      (`' Forward Deployed (Echo) - Austin, TX '`). `.trim()`
 *      uniformly strips both leading and trailing pad bytes.
 *      **84th cohort plugin to apply D-10; first cohort
 *      observation of the leading-AND-trailing-pad sub-form
 *      on a single listing.**
 *
 *   5. **D-11 — omitted (clean pass-through).** 0 of 4 unique
 *      wire department names padded (`'Data'`, `'Engineering'`,
 *      `'Marketing'`, `'Product'`); wire `departments[0].name`
 *      flows through byte-for-byte without `.trim()` overlay.
 *      **110th cohort plugin with fully-clean department
 *      pass-through.**
 */
const COMPANY_NAME = 'Acrisure Innovation';
const ID_PREFIX = 'acrisureinnovation-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'acrisureinnovation', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ACRISUREINNOVATION,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AcrisureInnovationService implements IScraper {
  private readonly logger = new Logger(AcrisureInnovationService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Acrisure Innovation');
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
      this.logger.log(`Acrisure Innovation: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ACRISUREINNOVATION;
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

    this.logger.log(`Acrisure Innovation: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
