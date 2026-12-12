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
 * Adaptive Biotechnologies Corporation — operator of the
 * **Seattle-HQ commercial immunosequencing platform** built
 * around the immunoSEQ T-cell / B-cell receptor repertoire
 * assay and the clonoSEQ minimal-residual-disease blood test
 * for lymphoid malignancies (NASDAQ: ADPT; founded by Harlan
 * & Chad Robins in 2009 in Seattle, Washington; raised a
 * $300M Series E in 2018; ships the immunoSEQ research
 * platform, the FDA-cleared clonoSEQ assay across the
 * blood-cancer minimal-residual-disease segment, and the
 * T-Detect COVID/Lyme/CMV antigen-mapping diagnostic line —
 * alongside peers Natera, Guardant Health, Exact Sciences,
 * and Veracyte — with FY2024 ATS postings concentrated
 * across the **Laboratory Operations**, **Commercial
 * Operations**, **Diagnostics Clinical Services**,
 * **Diagnostics Sales**, **Digital Health**, **Executive**,
 * **IT Systems & Infrastructure**, **Legal**, **Research and
 * Innovation**, and **Sales & Business Development**
 * delivery verticals across Seattle, WA (HQ), Minneapolis,
 * MN, and Remote/WFH) — publishes its consolidated careers
 * board through Greenhouse at the bare slug
 * `adaptivebiotechnologies` (23 bytes; wire `company_name
 * === 'Adaptive Biotechnologies'` 24 bytes; see Spec 187
 * § 10 D-09).
 *
 * **One structural deviation from the Acurus Solutions
 * (Spec 186) template** — D-04 sub-axis: variant 2
 * (canonical Greenhouse host) → **NEW variant 47** (first
 * cohort observation): HTTPS + `www.`-prefixed truncated-
 * bare-brand `.com` (drop `nologies` from `biotechnologies`
 * → `adaptivebiotech.com` 19-byte domain) + 2-segment
 * `/career-listings/listing` apply-page path **without a
 * trailing slash** + **single-id query** `?gh_jid=<id>`.
 * The **brand-domain-token-truncation** is the novel sub-
 * feature — the slug retains the full `biotechnologies`
 * token (23-byte slug) while the public-facing domain
 * truncates to `biotech` (drop the 9-byte `nologies`
 * suffix). The trim semantics remain unchanged. **Not a
 * re-spin** (structural NEW variant, not a sub-axis shift).
 *
 *   1. **D-04 — NEW wire-shape variant 47 (first cohort
 *      observation).** `https://www.adaptivebiotech.com/career-listings/listing?gh_jid=<id>`
 *      — HTTPS + `www.`-prefixed truncated-bare-brand `.com`
 *      (drop `nologies` from `biotechnologies` → 19-byte
 *      domain `adaptivebiotech.com`) + 2-segment
 *      `/career-listings/listing` apply-page path **without
 *      a trailing slash** + **single-id query**
 *      `?gh_jid=<id>`. The **fiftieth distinct wire-shape
 *      variant** in the company-direct cohort (after Textio
 *      variant 46 at Spec 174). The plugin emits
 *      `listing.absolute_url` byte-for-byte; the fallback
 *      constructor (when the wire omits `absolute_url`)
 *      defaults to canonical Greenhouse variant-2 form
 *      `https://job-boards.greenhouse.io/adaptivebiotechnologies/jobs/<id>`
 *      (same fallback strategy as Textio / Symphony /
 *      Samsara / Klaviyo / Bird / Collective Health /
 *      Netskope). **First cohort observation of brand-
 *      domain-token-truncation** (slug retains full
 *      `biotechnologies` while domain drops `nologies`).
 *      **First cohort observation of no-trailing-slash 2-
 *      segment apply-page path within a NEW-variant D-04
 *      observation**. **First cohort observation of single-
 *      id `?gh_jid=`-only query within a NEW-variant D-04
 *      observation** (Textio variant 46 carried dual-id
 *      `?job=<id>&gh_jid=<id>`).
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *      **One-hundred-and-forty-third** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name omitted at runtime; wire form
 *      pass-through (case-symmetric 2-token PascalCase).**
 *      Wire `company_name === 'Adaptive Biotechnologies'`
 *      byte-for-byte (24 bytes — 2-token PascalCase
 *      `'Adaptive'` 8 bytes + `'Biotechnologies'` 15 bytes
 *      + 1 ASCII space; every wire token PascalCase cap-at-
 *      byte-0-only). Slug `adaptivebiotechnologies` 23 bytes
 *      is byte-for-byte the space-strip + lowercase of the
 *      wire (canonical case-symmetric 2-token PascalCase
 *      sub-form). **One-hundred-and-thirty-fourth cohort
 *      plugin to omit D-09.**
 *
 *   4. **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *      1 of 13 wire titles in the run-397 probe carries
 *      trailing ASCII-space padding (`'Clinical Lab
 *      Technologist II '` — 30-byte payload + 1 trailing
 *      ASCII space). Pad rate ~7.7 % (1/13), trailing-only.
 *      **Eighty-seventh cohort plugin to apply D-10.**
 *
 *   5. **D-11 — fully-clean department pass-through.** 0 of
 *      10 unique wire department names padded
 *      (`'Commercial Operations'`, `'Diagnostics Clinical
 *      Services'`, `'Diagnostics Sales'`, `'Digital
 *      Health'`, `'Executive'`, `'IT Systems &
 *      Infrastructure'`, `'Laboratory Operations'`,
 *      `'Legal'`, `'Research and Innovation'`, `'Sales &
 *      Business Development'`). Pass-through preserves byte-
 *      for-byte. **One-hundred-and-fourteenth cohort plugin**
 *      with fully-clean department pass-through (D-11
 *      omitted).
 */
const COMPANY_NAME = 'Adaptive Biotechnologies';
const ID_PREFIX = 'adaptivebiotechnologies-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'adaptivebiotechnologies', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ADAPTIVEBIOTECHNOLOGIES,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AdaptiveBiotechnologiesService implements IScraper {
  private readonly logger = new Logger(AdaptiveBiotechnologiesService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Adaptive Biotechnologies');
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
      this.logger.log(`Adaptive Biotechnologies: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ADAPTIVEBIOTECHNOLOGIES;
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

    this.logger.log(`Adaptive Biotechnologies: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
