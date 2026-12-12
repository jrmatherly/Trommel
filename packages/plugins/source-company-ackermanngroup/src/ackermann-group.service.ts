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
 * Ackermann Group, LLC — operator of the **dominant Midwest
 * U.S. private-sector mixed-use real-estate development and
 * multi-family / commercial property-management platform**
 * providing in-house leasing, on-site maintenance, asset-
 * management, and investor reporting across a portfolio of
 * Class-A apartment communities and ground-up multi-family /
 * commercial developments (founded by Marvin Ackermann in
 * Cincinnati, Ohio, in 1938 as a single-asset real-estate
 * developer; privately held; family-operated through three
 * generations; serves long-term-hold multi-family investors,
 * commercial-asset partners, and on-site residents at owned-
 * and-managed Class-A apartment communities across the Greater
 * Cincinnati / Columbus / Dayton metropolitan footprint;
 * ships in-house leasing, on-site maintenance, centralized
 * leasing-support, asset-management, and investor-reporting
 * services across the Ohio multi-family / commercial real-
 * estate-services segment — alongside competitors The Connor
 * Group, Drucker + Falk, NorthPoint Realty, Towne Properties,
 * and Crawford Hoying — with an office-resident workforce
 * concentrated across Cincinnati, OH (HQ), Columbus, OH,
 * Dublin, OH, Westerville, OH, Canal Winchester, OH, and
 * Miamisburg, OH) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `ackermanngroup` (wire
 * `company_name === 'Ackermann Group'` — see Spec 177 § 10
 * D-09).
 *
 * **Two structural deviations from the Shopmonkey template** —
 *
 *   - **D-09 sub-axis:** case-symmetric bare-brand
 *     (`'Shopmonkey'` 10 bytes — 1 token) → **two-token
 *     PascalCase + space-strip** (`'Ackermann Group'` 15
 *     bytes — 2 tokens, both PascalCase with caps at byte
 *     index 0 of each token, single internal ASCII space
 *     stripped to yield 14-byte slug `ackermanngroup`).
 *
 *   - **D-11 sub-axis:** clean pass-through-with-depts (0 of
 *     6 unique populated Shopmonkey depts padded) →
 *     **completely-absent departments form** (0 of 12
 *     Ackermann listings carry a department; wire
 *     `departments[]` array is empty for every listing).
 *     **First cohort observation of the completely-absent
 *     departments sub-axis.**
 *
 *   1. **D-04 — wire-shape variant 10 (legacy hosted-board apex).**
 *     `https://boards.greenhouse.io/ackermanngroup/jobs/<id>?gh_jid=<id>`.
 *     **Ninth** plugin in the cohort to use variant 10 (after
 *     Chime, Faire, Flexport, Braze, Descript, Justworks,
 *     Founders, Shopmonkey).
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-thirty-third** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name omitted at runtime; wire form
 *     pass-through.** Wire `company_name === 'Ackermann Group'`
 *     byte-for-byte (15 bytes). First wire token `Ackermann`
 *     9 bytes carries PascalCase cap at index 0; second wire
 *     token `Group` 5 bytes carries PascalCase cap at index 0;
 *     single internal ASCII space stripped to yield the
 *     lowercase 14-byte slug `ackermanngroup`.
 *
 *   4. **D-10 — wire-title trim OMITTED.** 0 of 12 wire titles
 *      in the run-387 probe carry whitespace padding. The
 *      plugin emits `listing.title` byte-for-byte without a
 *      `.trim()`. **Forty-first cohort plugin to omit D-10**.
 *
 *   5. **D-11 — completely-absent departments form.** 0 of 12
 *      listings carry a department; the wire `departments[]`
 *      array is empty for every listing in the run-387 probe.
 *      The `.departments?.[0]?.name ?? null` chain returns
 *      `null` uniformly across the wire — every emitted
 *      JobPostDto carries `department === null`. **First
 *      cohort observation of the completely-absent
 *      departments sub-axis.**
 */
const COMPANY_NAME = 'Ackermann Group';
const ID_PREFIX = 'ackermanngroup-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'ackermanngroup', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ACKERMANNGROUP,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AckermannGroupService implements IScraper {
  private readonly logger = new Logger(AckermannGroupService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Ackermann Group');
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
      this.logger.log(`Ackermann Group: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ACKERMANNGROUP;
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

    this.logger.log(`Ackermann Group: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
