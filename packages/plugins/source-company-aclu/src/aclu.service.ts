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
 * American Civil Liberties Union, Inc. — operator of the
 * **dominant U.S. nonprofit civil-liberties advocacy,
 * constitutional-litigation, and grassroots-mobilization
 * platform** providing pro-bono impact litigation, federal /
 * state legislative-advocacy campaigns, state-affiliate
 * coalition organizing, and rapid-response constitutional-
 * rights defense across First-Amendment, voting-rights,
 * reproductive-freedom, criminal-justice-reform, capital-
 * punishment, immigrants'-rights, racial-justice, and LGBTQ+-
 * rights litigation portfolios (founded by Roger Baldwin,
 * Crystal Eastman, Albert DeSilver, Norman Thomas, and Helen
 * Keller in New York City on 1920-01-19 as a successor to the
 * Civil Liberties Bureau; 501(c)(4) tax-exempt advocacy
 * organization paired with the ACLU Foundation 501(c)(3)
 * litigation arm; serves dues-paying members, pro-bono
 * cooperating attorneys, and affiliated state-chapter
 * litigation teams across all 50 U.S. states plus Puerto
 * Rico and Washington, DC; ships nationwide impact-litigation
 * docket, state-affiliate-coordinated legislative-advocacy
 * campaigns, federal-court amicus briefs, public-education /
 * member-mobilization programs, and rapid-response
 * constitutional-defense alerts across the U.S. nonprofit
 * civil-liberties advocacy segment — alongside competitors
 * NAACP Legal Defense Fund, Southern Poverty Law Center,
 * Electronic Frontier Foundation, Center for Constitutional
 * Rights, Lambda Legal, Knight First Amendment Institute,
 * American Bar Association Center for Human Rights, and
 * Brennan Center for Justice — with a hybrid distributed
 * workforce concentrated across New York, NY (HQ / National
 * Office), Washington, DC (Washington Legislative Office),
 * San Francisco, CA, Durham, NC, and Remote across the United
 * States) — publishes its consolidated National Office careers
 * board through Greenhouse at the bare slug `aclu` (wire
 * `company_name === 'ACLU - National Office'` — see Spec 178
 * § 10 D-09).
 *
 * **One structural deviation from the AccuWeather (Spec 175)
 * template** —
 *
 *   - **D-09 sub-axis:** TWO-cap PascalCase + slug-truncation
 *     (`'AccuWeather Careers'` 19 bytes — 2 tokens, caps at
 *     0/4 of the first token, 1 trailing PascalCase token
 *     dropped) → **all-caps acronym + space-hyphen-space
 *     separator + multi-token suffix → first-token-only-
 *     lowercase slug-truncation** (`'ACLU - National Office'`
 *     22 bytes — 4 wire-tokens split by ASCII spaces: `ACLU`
 *     4-byte all-caps with caps at every byte 0/1/2/3, `-`
 *     1-byte ASCII hyphen separator, `National` 8-byte
 *     PascalCase cap-at-0, `Office` 6-byte PascalCase cap-at-0;
 *     3 wire-tokens dropped including the ASCII-hyphen
 *     separator; yielding the 4-byte lowercase slug `aclu`).
 *     **First cohort observation of (a) an ASCII-hyphen wire-
 *     token being dropped in a slug-truncation D-09 sub-form
 *     AND (b) an all-caps acronym as the first wire-token of
 *     a slug-truncation D-09 sub-form.**
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/aclu/jobs/<id>`.
 *     **Seventy-seventh** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-thirty-fourth** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name omitted at runtime; wire form
 *     pass-through.** Wire `company_name === 'ACLU - National
 *     Office'` byte-for-byte (22 bytes). First wire-token
 *     `ACLU` 4 bytes carries all-caps case-asymmetry at every
 *     byte index 0/1/2/3 vs lowercase 4-byte slug `aclu`; wire
 *     drops 3 trailing tokens (`-`, `National`, `Office`),
 *     including the ASCII-hyphen separator. **125th cohort
 *     plugin to omit D-09.** **First cohort observation of (a)
 *     an ASCII-hyphen wire-token being dropped in a slug-
 *     truncation D-09 sub-form AND (b) an all-caps acronym as
 *     the first wire-token of a slug-truncation D-09 sub-
 *     form.**
 *
 *   4. **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     2 of 40 wire titles in the run-388 probe carry trailing
 *     ASCII-space padding (~5.0 % pad rate). **Eighty-first
 *     cohort plugin to apply D-10**.
 *
 *   5. **D-11 — wire-department `.trim()` applied (trailing-
 *     pad form).** 1 of 14 unique wire department names padded
 *     (`'National Political & Advocacy '`, 30 bytes, on 3 of
 *     40 listings). **Twenty-second cohort plugin to apply
 *     D-11**.
 */
const COMPANY_NAME = 'ACLU';
const ID_PREFIX = 'aclu-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'aclu', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ACLU,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AcluService implements IScraper {
  private readonly logger = new Logger(AcluService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape ACLU');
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
      this.logger.log(`ACLU: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ACLU;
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

    this.logger.log(`ACLU: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
