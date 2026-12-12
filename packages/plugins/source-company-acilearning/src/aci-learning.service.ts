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
 * ACI Learning, LLC — operator of the **dominant U.S.
 * private-sector IT certification training and audit-
 * readiness education platform** providing instructor-led +
 * self-paced IT, audit, and cybersecurity training
 * courseware (founded as ITProTV in 2013 in Gainesville,
 * Florida; rebranded as ACI Learning in 2021 after the Audit
 * Career Institute / Misti merger; privately held; serves
 * enterprise IT teams, individual learners pursuing CompTIA /
 * Cisco / Microsoft / ISACA certifications, plus career-
 * changer cohorts at the in-person Tech Academy campuses;
 * ships ACI Learning Hubs (subscription on-demand IT training
 * catalogue), ACI Learning Tech Academy (in-person 28-week IT
 * bootcamp at Dallas / San Antonio / Salt Lake City / Denver
 * campuses), ACI Learning Audit (audit-readiness training
 * under the legacy Misti / Audit Career Institute brand),
 * and ACI Learning IT-Pro (legacy ITProTV catalogue) across
 * the global IT-training segment — alongside competitors
 * CompTIA, Pluralsight, Coursera, Udemy, LinkedIn Learning,
 * O'Reilly, Skillsoft, and Cybrary — with a hybrid
 * distributed workforce concentrated across Gainesville, FL
 * (HQ), Dallas, TX (Tech Academy campus), San Antonio, TX
 * (Tech Academy campus), Salt Lake City, UT (Tech Academy
 * campus), Denver, CO (Tech Academy campus), and Remote
 * across the United States) — publishes its consolidated
 * careers board through Greenhouse at the bare slug
 * `acilearning` (wire `company_name === 'ACI Learning'` —
 * see Spec 176 § 10 D-09).
 *
 * **One structural deviation from the Collective Health
 * template** —
 *
 *   - **D-09 sub-axis:** case-symmetric two-token space-strip
 *     (`'Collective Health'`) → **acronym-prefix + PascalCase-
 *     suffix + space-strip** (`'ACI Learning'`). **First
 *     cohort observation of acronym-prefix + PascalCase-
 *     suffix + space-strip D-09 sub-pattern co-occurring in
 *     the same wire `company_name`.**
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/acilearning/jobs/<id>`.
 *     **Seventy-sixth** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-thirty-second** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name omitted at runtime; wire form
 *     pass-through.** Wire `company_name === 'ACI Learning'`
 *     byte-for-byte (12 bytes). First wire token `ACI` 3
 *     bytes carries all-caps acronym sub-pattern (caps at
 *     0/1/2 vs lowercase 3-byte slug-prefix `aci`); second
 *     wire token `Learning` 8 bytes carries PascalCase sub-
 *     pattern (caps at 0 vs lowercase 8-byte slug-suffix
 *     `learning`); single internal ASCII space stripped to
 *     yield the lowercase 11-byte slug `acilearning`. **First
 *     cohort plugin with an all-caps acronym prefix as the
 *     leading token of a space-strip multi-token wire form.**
 *
 *   4. **D-10 — wire-title `.trim()` retained defensively (no-op form).**
 *     0 of 5 wire titles in the run-386 probe carry padding;
 *     `.trim()` is a safe no-op. **Fortieth cohort plugin to
 *     omit D-10**.
 *
 *   5. **D-11 — wire-department `.trim()` omitted (no-op form).**
 *     0 of 4 unique wire department names padded in the
 *     run-386 probe. **One-hundred-and-fifth cohort plugin**
 *     with fully-clean department pass-through.
 */
const COMPANY_NAME = 'ACI Learning';
const ID_PREFIX = 'acilearning-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'acilearning', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ACILEARNING,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AciLearningService implements IScraper {
  private readonly logger = new Logger(AciLearningService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape ACI Learning');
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
      this.logger.log(`ACI Learning: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ACILEARNING;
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

    this.logger.log(`ACI Learning: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
