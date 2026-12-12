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
 * Squarespace, Inc. — operator of the dominant all-in-one
 * website-builder + ecommerce / scheduling / domains platform
 * pioneered around the templated-CMS-and-domain-registrar data
 * model (founded by Anthony Casalena in 2003 in New York City;
 * IPO'd on NYSE as `SQSP` in May 2021 via direct listing; ships
 * a unified subscription product spanning website-builder,
 * ecommerce storefront, Acuity-Scheduling appointment-booking,
 * and domain-registrar across the SMB-website segment —
 * alongside competitors Wix, Shopify, Weebly, GoDaddy, and
 * WordPress.com — with a hybrid distributed workforce
 * concentrated across New York City, Dublin, Portland OR, and
 * Remote across the United States, Ireland, and the United
 * Kingdom) — publishes its consolidated careers board through
 * Greenhouse at the bare slug `squarespace` (the lowercase
 * brand name; case-symmetric with the wire `company_name ===
 * 'Squarespace'`; see Spec 088 § 10 D-05).
 *
 * **One structural deviation from the Marqeta (Spec 084)
 * template** — D-04 wire-shape variant 22 (first cohort plugin
 * to use variant 22; **first cohort observation of HTTP scheme**
 * in the wire URL — every prior cohort variant uses HTTPS).
 * All other axes share with Marqeta: D-08 entity-decode-then-
 * tag-strip, D-09 omitted with case-symmetric bare-brand wire,
 * D-10 applied (Squarespace 9/36 padded ~25 %; Marqeta 2/33
 * padded ~6.1 %), D-11 omitted (departments fully clean).
 *
 *   1. **D-04 — wire-shape variant 22 (HTTP-scheme `www.`-
 *      prefixed brand-domain `/about/careers` query-only-id —
 *      first cohort observation of HTTP scheme).** Squarespace
 *      publishes its `absolute_url` on a **previously-
 *      unobserved** shape
 *      `http://www.squarespace.com/about/careers?gh_jid=<id>`
 *      with three new sub-axes:
 *      a) **HTTP scheme** (not HTTPS) — distinct from every
 *         prior cohort variant which all use HTTPS. The
 *         `http://` scheme is not a security concern (HSTS
 *         preload auto-upgrades in all modern browsers) but is
 *         a wire-side anomaly worth capturing. **First cohort
 *         observation of HTTP scheme** in the wire URL.
 *      b) **`www.`-prefixed brand-domain** — same `www.` prefix
 *         as variants 16 (Stitch Fix), 19 (Fivetran), 20
 *         (Lookout).
 *      c) **`/about/careers` path** — distinct from variant
 *         19's singular `/careers/job` and variant 20's
 *         `/careers/job-post`; the `/about/` segment prefix is
 *         a marketing-page ancestor distinct from prior cohort
 *         variants.
 *      Single `gh_jid` query parameter. **First** plugin in the
 *      cohort to use **wire-shape variant 22** — the **twenty-
 *      fifth distinct wire-shape variant** in the company-direct
 *      cohort.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte
 *      including the `http://` scheme. The **fallback** `jobUrl`
 *      constructor defaults to the canonical Greenhouse
 *      **variant-2** form
 *      `https://job-boards.greenhouse.io/squarespace/jobs/<id>`
 *      (HTTPS) — same fallback strategy as ClassPass / Epic
 *      Games / fuboTV / Lattice / Stitch Fix / Udemy /
 *      Bitwarden / Fivetran / Lookout / Peloton.
 *
 * Shared with Marqeta:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Forty-fourth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Squarespace'` byte-for-byte (11 bytes
 *     — fully clean, case-symmetric with the lowercase slug).
 *     **Thirty-seventh cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied.** 9 of 36 wire
 *     titles in the run-298 probe carry trailing ASCII-space
 *     padding (~25 % pad rate; e.g. `'Connections & Community
 *     Lead '`, `'Lead FP&A Analyst, Consolidations '`,
 *     `'Manager, Detection & Incident Response '`). All
 *     trailing-only. **Twenty-fourth cohort plugin to apply
 *     D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 36
 *     wire department names padded (`'Engineering (Domains &
 *     Apps)'`, `'People'`, `'Finance'`, `'Domains &
 *     Applications'`, `'Legal & Communications'`,
 *     `'Engineering'`, `'Product'`, `'Customer Operations'` —
 *     clean multi-token forms with internal whitespace,
 *     ampersands, and parentheses). **Thirty-fourth cohort
 *     plugin** with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Squarespace';
const ID_PREFIX = 'squarespace-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'squarespace', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.SQUARESPACE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class SquarespaceService implements IScraper {
  private readonly logger = new Logger(SquarespaceService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Squarespace');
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
      this.logger.log(`Squarespace: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.SQUARESPACE;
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

    this.logger.log(`Squarespace: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
