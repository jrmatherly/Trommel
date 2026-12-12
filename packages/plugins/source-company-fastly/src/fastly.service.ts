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
 * Fastly, Inc. — operator of the **dominant edge-cloud platform
 * pioneered around the programmable-CDN / Compute@Edge / image-
 * optimization / DDoS-protection data model** (founded by Artur
 * Bergman in 2011 in San Francisco; public on the NYSE since
 * May 2019 IPO under ticker `FSLY` at a $2.6B initial
 * valuation; ships Fastly's globally-distributed edge network
 * (Compute@Edge, Image Optimization, Cloud Security, Bot
 * Management, DDoS Protection, Next-Gen WAF) across the edge-
 * cloud / CDN / web-performance segment — alongside competitors
 * Cloudflare, Akamai, AWS CloudFront, and AT&T Edgecast — with
 * a hybrid distributed workforce concentrated across San
 * Francisco (HQ), Denver, New York, Pune (India), London, and
 * Remote across the United States, India, the United Kingdom,
 * the European Union, and the Asia-Pacific region) — publishes
 * its consolidated careers board through Greenhouse at the bare
 * slug `fastly` (the lowercase brand-name; case-symmetric with
 * the wire `company_name === 'Fastly'`; see Spec 113 § 10
 * D-05).
 *
 * **One structural deviation from the Squarespace (Spec 088)
 * template** — D-04 wire-shape variant 30 (first cohort plugin
 * to use variant 30; **first cohort observation of HTTPS-scheme
 * `/about/jobs/apply` query-only-id**). Variant 30 is the HTTPS
 * sister to Squarespace's variant 22 (HTTP `/about/careers`).
 * All other axes share with Squarespace: D-08 entity-decode-
 * then-tag-strip, D-09 omitted with case-symmetric bare-brand
 * wire, D-10 applied (Fastly 1/64 padded ~1.6 % — second-lowest
 * D-10 pad rate observed in cohort), D-11 omitted (departments
 * fully clean).
 *
 *   1. **D-04 — wire-shape variant 30 (HTTPS-scheme `www.`-
 *      prefixed brand-domain `/about/jobs/apply` query-only-id —
 *      first cohort observation).** Fastly publishes its
 *      `absolute_url` on a **previously-unobserved** shape
 *      `https://www.fastly.com/about/jobs/apply?gh_jid=<id>`
 *      with three sub-axes:
 *      a) **HTTPS scheme** (HTTPS sister to Squarespace's
 *         variant 22 HTTP `/about/careers` — restoring HTTPS
 *         while keeping the `/about/`-ancestor pattern).
 *      b) **`www.`-prefixed brand-domain** — same `www.` prefix
 *         as variants 16 (Stitch Fix), 19 (Fivetran), 20
 *         (Lookout), 22 (Squarespace).
 *      c) **`/about/jobs/apply` path** — distinct from variant
 *         22's `/about/careers`; the `/about/jobs/<leaf>` form
 *         with a `/jobs/` mid-segment + `/apply` leaf is the
 *         **first cohort observation** of this combination.
 *      Single `gh_jid` query parameter. **First** plugin in the
 *      cohort to use **wire-shape variant 30** — the **thirty-
 *      third distinct wire-shape variant** in the company-direct
 *      cohort.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte;
 *      the **fallback** `jobUrl` constructor defaults to the
 *      canonical Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/fastly/jobs/<id>`.
 *
 * Shared with Squarespace:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Sixty-ninth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Fastly'` byte-for-byte (6 bytes —
 *     fully clean, case-symmetric with the lowercase 6-byte slug
 *     `fastly`). **Sixtieth cohort plugin to omit D-09 — crosses
 *     the 60-plugin D-09-omission threshold at this run**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     1 of 64 wire titles in the run-323 probe carries trailing
 *     ASCII-space padding (~1.6 % pad rate; second-lowest D-10
 *     pad rate observed in cohort, just behind Braze's ~1.4 %).
 *     **Thirty-seventh cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 64
 *     wire department names padded across 28 unique departments
 *     (`'Sales Engineering'`, `'Cloud Engineering - COR'`,
 *     `'Customer Security - CSOC'`, `'CFO'`, `'Infrastructure
 *     Engineering'`, `'Finance Systems'`, `'Information
 *     Technology'`, `'Human Resources'`, `'Solution
 *     Engineering'`, plus 19 others — clean multi-token forms
 *     with internal whitespace, hyphens, and acronym suffixes).
 *     **Fifty-fourth cohort plugin** with fully-clean department
 *     pass-through.
 */
const COMPANY_NAME = 'Fastly';
const ID_PREFIX = 'fastly-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'fastly', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.FASTLY,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class FastlyService implements IScraper {
  private readonly logger = new Logger(FastlyService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Fastly');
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
      this.logger.log(`Fastly: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.FASTLY;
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

    this.logger.log(`Fastly: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
