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
 * Oscar Insurance Corporation (Oscar Health, Inc., dba Hi
 * Oscar) — operator of the **dominant US-tech-first health-
 * insurance-as-a-platform pioneered around the member-
 * experience-as-software / +Oscar API-driven underwriting /
 * risk-bearing-tech-broker data model** (founded by Mario
 * Schlosser, Joshua Kushner, and Kevin Nazemi in 2012 in
 * New York City; public on the NYSE since March 2021 IPO
 * under ticker `OSCR` at ~$7.9B initial valuation; ships
 * Oscar Health (ACA Marketplace + Medicare Advantage +
 * Cigna+Oscar SMB partnership), +Oscar (the API-based
 * platform sold B2B), Oscar Concierge (member-experience
 * hub), Oscar Provider Network, and Oscar Virtual Care
 * across the tech-first-health-insurance / risk-bearing-
 * payvider / Medicare-Advantage segment — alongside
 * competitors Bright Health, Clover Health, Devoted Health,
 * Alignment Healthcare, Cigna, UnitedHealth, Humana, and
 * Anthem — with a hybrid distributed workforce concentrated
 * across New York City (HQ), Tempe, Los Angeles, and Remote
 * across the United States) — publishes its consolidated
 * careers board through Greenhouse at the bare slug `oscar`
 * (the lowercase 5-byte slug; **first-cohort slug-extra-word
 * asymmetric** vs the wire `company_name === 'Oscar Health'`
 * — slug 5 bytes vs wire 12 bytes; wire adds the entire
 * second token `' Health'` beyond the slug).
 *
 * **Two structural deviations from the Squarespace (Spec 088)
 * template** — D-04 sub-axis (variant 22 → variant 35) AND
 * D-09 sub-axis (Squarespace case-symmetric → Oscar first-
 * cohort slug-extra-word asymmetric).
 *
 *   1. **D-04 — wire-shape variant 35 (HTTP-scheme `www.`-
 *      prefixed parent-domain `hioscar.com` `/careers/<id>`
 *      id-in-path + gh_jid query — first cohort observation).**
 *      Oscar publishes its `absolute_url` on a **previously-
 *      unobserved** shape
 *      `http://www.hioscar.com/careers/<id>?gh_jid=<id>` with
 *      four sub-axes:
 *      a) **HTTP scheme** (second cohort observation after
 *         Squarespace's variant 22).
 *      b) **`www.`-prefixed parent-domain `hioscar.com`** —
 *         distinct from the `oscar.com` slug-matching
 *         expectation.
 *      c) **`/careers/<id>` path** — distinct from
 *         Squarespace's `/about/careers`.
 *      d) **Id-in-path + gh_jid query (dual-id form)** — same
 *         dual-id pattern as Okta's variant 31 / ClassPass's
 *         variant 12.
 *      **First** plugin in the cohort to use **wire-shape
 *      variant 35** — the **thirty-eighth distinct wire-
 *      shape variant** in the company-direct cohort.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte
 *      including the HTTP scheme; the **fallback** `jobUrl`
 *      constructor defaults to the canonical Greenhouse
 *      **variant-2** form (HTTPS)
 *      `https://job-boards.greenhouse.io/oscar/jobs/<id>`.
 *
 *   2. **D-09 — brand-name trim omitted with FIRST-COHORT
 *      slug-extra-word asymmetric wire form.** Slug `oscar`
 *      (5 bytes) vs wire `'Oscar Health'` (12 bytes — wire
 *      adds the entire second token `' Health'` beyond the
 *      slug). **Distinct from prior internal-whitespace
 *      asymmetry cases** (Scale AI / Maven Clinic / Stitch
 *      Fix / New Relic / Dollar Shave Club / Misfits Market
 *      / Constant Contact / Modern Health) which all had
 *      the same letters split by a space — Oscar's wire has
 *      an entire extra word the slug lacks. **Eightieth
 *      cohort plugin to omit D-09 — crosses the 80-plugin
 *      D-09-omission threshold at this run.**
 *
 * Shared with Squarespace:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Eighty-ninth** plugin to apply D-08.
 *
 *   - **D-10 — wire-title `.trim()` applied with second-cohort
 *     leading-pad observation.** 2 of 247 wire titles in the
 *     run-343 probe carry pad bytes (~0.81 % pad rate —
 *     **lowest D-10 pad rate in cohort to date**) — 1
 *     trailing-pad (`'Senior Analyst, Data Analytics, SIU '`)
 *     + 1 **leading-pad** (`' Member & Provider Escalations
 *     Team Lead'`). **Second cohort observation of leading-
 *     pad title form** after Chainguard (Spec 122). The
 *     plugin's `.trim()` handles both directions
 *     transparently. **Fifty-third cohort plugin to apply
 *     D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of
 *     247 wire department names padded across 23 unique
 *     departments (`'Actuarial'`, `'Business Operations'`,
 *     `'Clinical'`, `'Compliance'`, `'Corporate Strategy'`,
 *     `'Data'`, `'Engineering'`, `'Finance'`, `'Insurance
 *     Operations'`, `'Insurance Product Strategy'`, `'Legal'`,
 *     `'Market P&L'`, plus 11 others — clean multi-token
 *     forms with internal whitespace and ampersands).
 *     **Seventy-first cohort plugin** with fully-clean
 *     department pass-through.
 */
const COMPANY_NAME = 'Oscar Health';
const ID_PREFIX = 'oscar-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'oscar', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.OSCAR,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class OscarService implements IScraper {
  private readonly logger = new Logger(OscarService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Oscar Health');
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
      this.logger.log(`Oscar Health: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.OSCAR;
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

    this.logger.log(`Oscar Health: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
