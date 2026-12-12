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
 * Descope, Inc. — operator of the **dominant developer-first
 * authentication-as-a-service platform pioneered around the
 * no-code-CIAM / passwordless-auth / drag-drop-flows data
 * model** (founded by Slavik Markovich, Rishi Bhargava, Hila
 * Stern, Hadas Cassorla, Limor Bergman Gross, Meir Wahnon,
 * and Gilad Shriki in 2022 in Los Altos, California; raised
 * ~$53M across rounds at peak ~$200M valuation in February
 * 2022 led by Lightspeed Venture Partners and GGV Capital;
 * ships Descope Authentication (passwordless / SSO / MFA /
 * passkeys / social login), Flows (drag-drop auth-flow
 * builder), Token Exchange, and Identity Federation across
 * the customer-identity-and-access-management (CIAM) /
 * authentication-as-a-service / passwordless segment —
 * alongside competitors Auth0 (Okta), Clerk, Stytch, FrontEgg,
 * WorkOS, and SuperTokens — with a hybrid distributed
 * workforce concentrated across Los Altos (HQ), Tel Aviv, and
 * Remote across the United States and Israel) — publishes
 * its consolidated careers board through Greenhouse at the
 * bare slug `descope` (case-symmetric with the wire
 * `company_name === 'Descope'`; see Spec 125 § 10 D-05).
 *
 * **One structural deviation from the Branch (Spec 121)
 * template** — D-11 applied (Branch 0/11 padded omitted;
 * Descope 2 of 3 unique dept names padded — `'Customer
 * Success '` and `'Engineering '`; listing-level pad rate
 * 6 of 8 ~75 % — the **highest D-11 listing-level pad rate
 * observed in the cohort to date**, surpassing AssemblyAI's
 * ~43 %).
 *
 *   1. **D-11 — wire-department `.trim()` APPLIED (trailing-
 *      pad form).** 2 of 3 unique wire department names
 *      padded; listing-level pad rate 6 of 8 (~75 %). The
 *      plugin applies `.trim()` to the wire
 *      `departments[0].name` byte-for-byte before downstream
 *      emit. **Eleventh cohort plugin to apply D-11**.
 *
 * Shared with Branch:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/descope/jobs/<id>`.
 *     **Forty-fourth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Eighty-first** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Descope'` byte-for-byte (7 bytes —
 *     fully clean, case-symmetric with the lowercase 7-byte
 *     slug `descope`). **Seventy-second cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 8 wire
 *     titles in the run-335 probe carry trailing pad bytes;
 *     the plugin emits `listing.title` byte-for-byte without
 *     a `.trim()`. **Twenty-fourth cohort plugin to omit D-10**.
 */
const COMPANY_NAME = 'Descope';
const ID_PREFIX = 'descope-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'descope', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.DESCOPE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class DescopeService implements IScraper {
  private readonly logger = new Logger(DescopeService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Descope');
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
      this.logger.log(`Descope: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.DESCOPE;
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

    this.logger.log(`Descope: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
