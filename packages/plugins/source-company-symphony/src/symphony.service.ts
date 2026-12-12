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
 * Symphony Communication Services LLC — operator of the
 * **dominant institutional-grade encrypted-collaboration-as-
 * a-service platform pioneered around the financial-services
 * secure-messaging data model** (founded by a Goldman Sachs
 * / JPMorgan / Bank of America / BlackRock / BNY Mellon /
 * Citadel / Citi / Credit Suisse / Deutsche Bank / HSBC /
 * Jefferies / Maverick Capital / Morgan Stanley / Nomura /
 * Wells Fargo consortium in 2014 in Palo Alto, CA after the
 * 2014 acquisition of the Perzo encrypted-messaging
 * platform; private since the 2019 Standard Industries /
 * Lakestar Series E round at $1.4B unicorn valuation; ships
 * Symphony Messaging, Voice Collaboration, Symphony Markets
 * (Cloud9 voice trading), and Symphony Manage across the
 * institutional-finance / front-office-trading / encrypted-
 * collaboration vertical — alongside competitors Bloomberg
 * Chat / Bloomberg IB, Microsoft Teams, Refinitiv Eikon
 * Messenger, Slack, ICE Chat, and FactSet Connect — with a
 * hybrid distributed workforce concentrated across Palo Alto
 * (HQ), New York City, London, Singapore, Sophia Antipolis
 * (France), Belfast, and Remote across the United States,
 * EMEA, and APAC) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `symphony` (case-
 * asymmetric with the wire `company_name === 'Symphony
 * Communication Services'` — slug truncates the wire to the
 * first token only; see Spec 172 § 10 D-09).
 *
 * **Two structural deviations from the Descope (Spec 125)
 * template** — D-04 sub-axis (variant 2 → NEW variant 45
 * first cohort observation) AND D-09 sub-axis (case-
 * symmetric bare brand → fifth-cohort slug-truncation multi-
 * token corp-suffix descriptive entity wire form). The trim
 * semantics remain unchanged.
 *
 *   - **D-04 — NEW wire-shape variant 45 (first cohort
 *     observation).** `https://symphony.com/company/apply?gh_jid=<id>`
 *     — HTTPS + bare brand-domain `.com` (no `www.`) +
 *     2-segment `/company/apply` apply-page path + query-
 *     only `?gh_jid=<id>` form. The **forty-eighth distinct
 *     wire-shape variant** in the company-direct cohort
 *     (after Samsara variant 44 at Spec 168). The plugin
 *     emits `listing.absolute_url` byte-for-byte; the
 *     fallback constructor (when the wire omits
 *     `absolute_url`) defaults to the canonical Greenhouse
 *     variant-2 form `https://job-boards.greenhouse.io/symphony/jobs/<id>`
 *     because the variant-45 vanity-domain shape may not be
 *     guaranteed-resolvable for all listing IDs (same
 *     fallback strategy as Samsara / Klaviyo / Bird /
 *     Collective Health / Netskope).
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-twenty-eighth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with FIFTH-COHORT
 *     slug-truncation asymmetric wire form.** Wire
 *     `company_name === 'Symphony Communication Services'`
 *     byte-for-byte (31 bytes — three-token corp-suffix
 *     descriptive entity name with two internal ASCII
 *     whitespace bytes). Slug `symphony` is 8 bytes
 *     lowercase — matches the first wire token only;
 *     truncates 2 trailing tokens (`Communication
 *     Services`). **Fifth cohort observation of slug-
 *     truncation D-09 sub-axis** after Oscar (Spec 133 —
 *     slug-extra-word, 1 token added), BEAM (Spec 136 —
 *     slug-acronym-expansion), Founders (Spec 148 — 4 tokens
 *     dropped), and Fox (Spec 149 — 5 tokens dropped).
 *     **Symphony drops 2 trailing tokens** — the shortest
 *     non-zero token-truncation factor in the cohort to
 *     date. **One-hundred-and-nineteenth cohort plugin to
 *     omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 16 wire
 *     titles in the run-382 probe carry pad bytes. The
 *     plugin emits `listing.title` byte-for-byte without a
 *     `.trim()`. **Thirty-eighth cohort plugin to omit
 *     D-10**.
 *
 *   - **D-11 — `departments[0].name` `.trim()` applied
 *     (trailing-pad form).** 1 of 6 unique wire department
 *     names padded (`'Customer Experience '`); the plugin
 *     applies `.trim()` to the wire `departments[0].name`
 *     byte-for-byte before downstream emit. **Twentieth
 *     cohort plugin to apply D-11**. The remaining 5 unique
 *     department names are clean (`'Business Operations'`,
 *     `'Engineering'`, `'Human Resources'`, `'Product
 *     Management'`, `'Sales and Account Management'`).
 */
const COMPANY_NAME = 'Symphony Communication Services';
const ID_PREFIX = 'symphony-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'symphony', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.SYMPHONY,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class SymphonyService implements IScraper {
  private readonly logger = new Logger(SymphonyService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Symphony Communication Services');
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
      this.logger.log(`Symphony Communication Services: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.SYMPHONY;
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

    this.logger.log(`Symphony Communication Services: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
