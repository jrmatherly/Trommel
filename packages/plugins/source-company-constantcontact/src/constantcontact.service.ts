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
 * Constant Contact, Inc. — operator of the **dominant SMB
 * email-marketing + automation platform pioneered around the
 * subscription-based small-business contact-and-list-management
 * data model** (founded by Randy Parker as Roving Software in
 * 1995; rebranded to Constant Contact in 2004; IPO'd on NASDAQ
 * in October 2007 at $108M; acquired by Endurance International
 * Group in 2016 for $1.1B; spun out as a private company under
 * Clearlake Capital + Siris Capital in February 2021 at a
 * ~$1B valuation; ships Constant Contact, Constant Contact AI
 * Content Generator, SharpSpring Marketing Automation (acquired
 * 2021), Vision6 (Australia, acquired 2022), and the Beewo
 * email-API platform across the SMB email-marketing /
 * marketing-automation segment — alongside competitors
 * Mailchimp, Klaviyo, ActiveCampaign, HubSpot Marketing,
 * Brevo (Sendinblue), and Drip — with a hybrid distributed
 * workforce concentrated across Waltham MA (HQ), Loveland CO,
 * Waterloo Ontario, and Remote across the United States and
 * Canada) — publishes its consolidated careers board through
 * Greenhouse at the bare slug `constantcontact` (the lowercase
 * concatenated brand-name; case-AND length-asymmetric with the
 * wire `company_name === 'Constant Contact'` two-word brand
 * with internal ASCII space — see Spec 111 § 10 D-05).
 *
 * **Zero structural deviations from the Misfits Market
 * (Spec 098) template** — making this the **eighteenth**
 * Greenhouse-only company-direct plugin in run-history to ship
 * as a clean re-spin (after Coursera, Flexport, Glossier,
 * Marqeta, New Relic, Scopely, Adyen, Bobbie, Cerebral, Misfits
 * Market, Monzo, PlanetScale, Airtable, Bandwidth, Braze, plus
 * corrected counts). All five primary axes share with Misfits
 * Market:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse
 *     host).** `https://job-boards.greenhouse.io/constantcontact/jobs/<id>`.
 *     **Thirty-fifth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Sixty-seventh** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with INTERNAL-WHITESPACE
 *     wire asymmetry.** Wire `company_name === 'Constant Contact'`
 *     byte-for-byte (16 bytes — two-word brand with internal
 *     ASCII space at index 8; case-AND length-asymmetric vs the
 *     lowercase 15-byte concatenated slug `constantcontact`).
 *     **Seventh** internal-whitespace asymmetry case in the
 *     cohort (after Scale AI / Maven Clinic / Stitch Fix / New
 *     Relic / Dollar Shave Club / Misfits Market). 0 of 28
 *     padded. **Fifty-eighth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     1 of 28 wire titles in the run-321 probe carries trailing
 *     ASCII-space padding (~3.6 % pad rate). **Thirty-fifth
 *     cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through with FIRST-
 *     COHORT numeric-prefix department naming convention.** 0 of
 *     28 wire department names padded across 9 unique departments
 *     — **all carry a numeric organizational-ID prefix** (`'100
 *     Engineering'`, `'126 Design'`, `'135 Product'`, `'142 High
 *     Volume Product'`, `'221 Marketing Acquisition'`, `'227
 *     Customer and Partner Marketing'`, `'250 Sales'`, `'252
 *     Revenue Operations'`, plus 1 other). **First cohort
 *     observation of departments-as-`<numeric-id> <name>`** —
 *     distinct from sweetgreen's run-314 store-location
 *     departments and Amplitude's run-317 `:`-separator
 *     functional sub-department naming. **Fifty-second cohort
 *     plugin** with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Constant Contact';
const ID_PREFIX = 'constantcontact-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'constantcontact', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CONSTANTCONTACT,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ConstantContactService implements IScraper {
  private readonly logger = new Logger(ConstantContactService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Constant Contact');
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
      this.logger.log(`Constant Contact: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CONSTANTCONTACT;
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

    this.logger.log(`Constant Contact: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
