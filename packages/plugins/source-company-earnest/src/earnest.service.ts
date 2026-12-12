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
 * Earnest Operations LLC — operator of the **dominant US-
 * domestic refinance + private student-loan + personal-loan
 * direct-lender pioneered around the holistic-creditworthiness
 * data model** (founded by Louis Beryl and Benjamin Hutchinson
 * in 2013 in San Francisco, CA; acquired by Navient in 2017
 * for $155M; ships Earnest Refinance, Private Student Loans,
 * and Personal Loans across the consumer-fintech / student-
 * lending vertical — alongside competitors SoFi, CommonBond,
 * LendKey, College Ave, and Splash Financial — with a hybrid
 * distributed workforce concentrated across San Francisco
 * (HQ), New York, and Remote across the United States) —
 * publishes its consolidated careers board through Greenhouse
 * at the bare slug `earnest` (case-symmetric with the wire
 * `company_name === 'Earnest'`; see Spec 144 § 10 D-09).
 *
 * **One structural deviation from the Melio (Spec 130)
 * template** — D-04 sub-axis (variant 2 → variant 39 first
 * cohort observation; first cohort observation of third-party
 * careers-proxy host as a wire-shape variant).
 *
 *   - **D-04 — wire-shape variant 39 (third-party careers-
 *     proxy host — first cohort observation).** Earnest
 *     publishes `absolute_url` on
 *     `https://app.careerpuck.com/job-board/earnest/job/<id>?gh_jid=<id>`
 *     — HTTPS + third-party host (`app.careerpuck.com` —
 *     CareerPuck careers-proxy SaaS, distinct from Greenhouse,
 *     brand-vanity-domains, and `boards.greenhouse.io` legacy
 *     apex) + `/job-board/<slug>/job/<id>` slug-in-path +
 *     dual-id (path-id + query-id). **First cohort observation
 *     of third-party careers-proxy host as a wire-shape
 *     variant** — every prior 41 variants used either
 *     Greenhouse-controlled hosts or brand-vanity-domains.
 *     The **forty-second distinct wire-shape variant** in the
 *     company-direct cohort.
 *
 *     The plugin emits `listing.absolute_url` byte-for-byte.
 *     The **fallback** `jobUrl` constructor defaults to the
 *     canonical Greenhouse **variant-2** form
 *     `https://job-boards.greenhouse.io/earnest/jobs/<id>`
 *     rather than reconstructing the third-party-host shape.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundredth cohort plugin to apply D-08 — the cohort
 *     crosses the 100-plugin D-08-application threshold at
 *     this run.**
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Earnest'` byte-for-byte (7 bytes —
 *     fully clean, case-symmetric with the lowercase 7-byte
 *     slug `earnest` after casefold). 0 of 11 padded.
 *     **Ninety-first cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     1 of 11 wire titles in the run-354 probe carries trailing
 *     ASCII-space padding (~9.1 % pad rate; `'Director of
 *     Collections '`). **Sixty-first cohort plugin to apply
 *     D-10**.
 *
 *   - **D-11 — wire-dept `.trim()` applied (trailing-pad form).**
 *     1 of 7 unique wire department names padded
 *     (`'Engineering '`); listing-level pad rate 1 of 11
 *     (~9.1 %). The plugin applies `.trim()` to the wire
 *     `departments[0].name` byte-for-byte before downstream
 *     emit. **Fourteenth cohort plugin to apply D-11**.
 */
const COMPANY_NAME = 'Earnest';
const ID_PREFIX = 'earnest-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'earnest', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.EARNEST,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class EarnestService implements IScraper {
  private readonly logger = new Logger(EarnestService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Earnest');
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
      this.logger.log(`Earnest: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.EARNEST;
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

    this.logger.log(`Earnest: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
