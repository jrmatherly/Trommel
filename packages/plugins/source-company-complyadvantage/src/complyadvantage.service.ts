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
 * ComplyAdvantage Ltd. — operator of the **dominant AI-driven
 * financial-crime risk intelligence and AML/CFT compliance
 * platform** (founded by Charles Delingpole in 2014 in London,
 * UK; private since the 2022 Series D round at ~$3B valuation;
 * ships ComplyAdvantage Customer Screening, Transaction
 * Monitoring, Adverse Media Screening, and Mesh AI agentic
 * workflow automation across the financial-crime-prevention /
 * AML-compliance / fintech-regtech vertical — alongside
 * competitors Refinitiv World-Check (LSEG), Dow Jones Risk &
 * Compliance, NameScan, Sanction Scanner, and ComplyCube — with
 * a hybrid distributed workforce concentrated across London
 * (HQ), New York City (US HQ), Singapore, Bucharest, and Remote
 * across the United Kingdom, the United States, EMEA, and APAC)
 * — publishes its consolidated careers board through Greenhouse
 * at the bare slug `complyadvantage` (case-asymmetric vs the
 * wire `company_name === 'ComplyAdvantage'` — TWO-cap PascalCase
 * form with caps at byte indices 0 and 6; see Spec 141 § 4).
 *
 * **One structural deviation from the Epic Games (Spec 069)
 * template** — D-09 sub-axis (Epic Games multi-token bare-
 * brand `'Epic Games'` with internal whitespace → ComplyAdvantage
 * TWO-cap PascalCase concatenated `'ComplyAdvantage'`).
 *
 *   - **D-04 — wire-shape variant 13 (bare brand-domain dual-
 *     id form).** ComplyAdvantage publishes `absolute_url` on
 *     `https://complyadvantage.com/careers/jobs/<id>?gh_jid=<id>`
 *     — bare brand-domain `complyadvantage.com` (no `www.`
 *     prefix) + `/careers/jobs/<id>` path + dual-id form
 *     (id-in-path + `gh_jid` query). **Sixth** plugin in the
 *     cohort to use **wire-shape variant 13** after Epic Games
 *     (Spec 069 — first observation), and the lineage of
 *     Bitwarden / Fivetran / Lattice / Stitch Fix sister forms.
 *     The plugin emits `listing.absolute_url` byte-for-byte;
 *     the **fallback** `jobUrl` constructor defaults to the
 *     canonical Greenhouse variant-2 form
 *     `https://job-boards.greenhouse.io/complyadvantage/jobs/<id>`
 *     rather than reconstructing the vanity-domain shape (same
 *     defence-in-depth strategy as Epic Games, Bitwarden, Stitch
 *     Fix).
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Ninety-seventh** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (TWO-cap PascalCase case-
 *     asymmetric wire form).** Wire `company_name === 'ComplyAdvantage'`
 *     byte-for-byte (15 bytes; case-asymmetric vs the lowercase
 *     15-byte slug `complyadvantage` at TWO byte indices: 0
 *     (`C` vs `c`) and 6 (`A` vs `a`) — caps form embedded
 *     `Advantage` word boundary). **Sixth cohort observation
 *     of TWO-cap PascalCase D-09 sub-axis** after SoFi (caps
 *     0/2), StockX (caps 0/5), xAI (caps 0/2 with lowercase
 *     first letter), LaunchDarkly (caps 0/6), and PagerDuty
 *     (caps 0/5). **Caps-at-0/6 matches LaunchDarkly exactly**
 *     — second cohort plugin with this caps-position sub-
 *     pattern. **Eighty-eighth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     8 of 33 wire titles in the run-351 probe carry trailing
 *     padding (~24.2 % pad rate, all trailing-only).
 *     **Sixtieth cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 33
 *     wire department names padded across 5 unique departments
 *     (`'Commercial'`, `'Technology'`, `'Finance'`, `'Marketing'`,
 *     `'Product'` — clean single-token forms). Pass-through
 *     preserves byte-for-byte. **Seventy-eighth cohort plugin**
 *     with fully-clean department pass-through.
 */
const COMPANY_NAME = 'ComplyAdvantage';
const ID_PREFIX = 'complyadvantage-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'complyadvantage', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.COMPLYADVANTAGE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ComplyAdvantageService implements IScraper {
  private readonly logger = new Logger(ComplyAdvantageService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape ComplyAdvantage');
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
      this.logger.log(`ComplyAdvantage: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.COMPLYADVANTAGE;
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

    this.logger.log(`ComplyAdvantage: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
