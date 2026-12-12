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
 * Opendoor Technologies, Inc. — operator of the **dominant
 * US-residential iBuyer + cash-offer-on-your-home platform
 * pioneered around the algorithmic-property-valuation-as-a-
 * service data model** (founded by Eric Wu, Keith Rabois, Ian
 * Wong, and JD Ross in 2014 in San Francisco; public on the
 * NASDAQ since December 2020 SPAC merger with Social Capital
 * Hedosophia II at $4.8B initial valuation under ticker
 * `OPEN`; ships Opendoor Cash Offer (instant-buy iBuying),
 * Opendoor List With Us (agent-assisted listing), Opendoor
 * Backed Offers, Opendoor Marketplace (B2B partnership with
 * Zillow), and Opendoor Home Improvements across the iBuyer
 * / instant-residential-real-estate / proptech segment —
 * alongside competitors Offerpad, Knock, Zillow Offers
 * (defunct 2021), Redfin Now (defunct 2022), and Bungalo —
 * with a hybrid distributed workforce concentrated across
 * San Francisco (HQ), Phoenix, Atlanta, Dallas, and Remote
 * across the United States) — publishes its consolidated
 * careers board through Greenhouse at the bare slug
 * `opendoor` (case-symmetric with the wire `company_name ===
 * 'Opendoor'`; see Spec 132 § 10 D-05).
 *
 * **One structural deviation from the Dremio (Spec 128)
 * template** — D-04 wire-shape variant 34 (first cohort
 * plugin to use variant 34; **first cohort observation of
 * HTTPS-scheme `www.`-prefixed brand-domain `/careers/open-
 * positions` query-only-id**). Variant 34 is sister to
 * Dremio's variant 33 (HTTPS + www + query-only-id, different
 * leaf path: `/careers/open-positions` no-trailing-slash vs
 * `/careers/job-postings/` with-trailing-slash).
 *
 *   1. **D-04 — wire-shape variant 34 (HTTPS-scheme `www.`-
 *      prefixed brand-domain `/careers/open-positions` query-
 *      only-id — first cohort observation).** Opendoor
 *      publishes its `absolute_url` on a **previously-
 *      unobserved** shape
 *      `https://www.opendoor.com/careers/open-positions?gh_jid=<id>`.
 *      **First** plugin in the cohort to use **wire-shape
 *      variant 34** — the **thirty-seventh distinct wire-
 *      shape variant** in the company-direct cohort.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte;
 *      the **fallback** `jobUrl` constructor defaults to the
 *      canonical Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/opendoor/jobs/<id>`.
 *
 * Shared with Dremio:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Eighty-eighth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Opendoor'` byte-for-byte (8 bytes —
 *     fully clean, case-symmetric with the lowercase 8-byte
 *     slug `opendoor`). **Seventy-ninth cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied with FIRST-COHORT
 *     internal-double-whitespace observation.** 4 of 66 wire
 *     titles in the run-342 probe carry trailing ASCII-space
 *     padding (~6.1 % pad rate) — but **one carries internal
 *     double-whitespace** (`'Customer Experience  Specialist '`
 *     — two consecutive spaces between `Experience` and
 *     `Specialist`, plus trailing pad). **First cohort
 *     observation of internal-double-whitespace title
 *     anomaly** in 51 prior D-10-applying plugins. The
 *     plugin's `.trim()` operation strips trailing pad
 *     transparently; **internal anomaly preserved byte-for-
 *     byte** as part of the title. **Fifty-second cohort
 *     plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 66
 *     wire department names padded across 11 unique departments
 *     (`'Engineering'`, `'Evergreen'`, `'Executive Support'`,
 *     `'Finance & Accounting'`, `'Home Operations'`,
 *     `'Information Technology & Security'`, `'Legal'`,
 *     `'Marketing'`, `'Research & Data Science'`, `'Sales &
 *     Support'`, `'Valuations'` — clean multi-token forms with
 *     internal whitespace and ampersands). **Seventieth cohort
 *     plugin** with fully-clean department pass-through —
 *     **the cohort crosses the 70-plugin D-11-omission
 *     threshold at this run**.
 */
const COMPANY_NAME = 'Opendoor';
const ID_PREFIX = 'opendoor-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'opendoor', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.OPENDOOR,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class OpendoorService implements IScraper {
  private readonly logger = new Logger(OpendoorService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Opendoor');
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
      this.logger.log(`Opendoor: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.OPENDOOR;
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

    this.logger.log(`Opendoor: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
