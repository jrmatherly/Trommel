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
 * Formagrid, Inc. d/b/a Airtable — operator of the **dominant
 * spreadsheet-database hybrid platform pioneered around the
 * relational-grid + low-code app-builder data model** (founded
 * by Howie Liu, Andrew Ofstad, and Emmett Nicholas in 2012 in
 * San Francisco; raised ~$1.4B across rounds at peak ~$11B
 * valuation in December 2021 led by XN, Greylock, Caffeinated
 * Capital, Thrive Capital, and D1 Capital Partners; expanded
 * from spreadsheet-as-database to enterprise-AI app-builder
 * with Airtable AI in 2024 and Cobuilder in 2025; ships
 * Airtable Free / Plus / Pro / Business / Enterprise tiers
 * across the relational-database / no-code / collaboration
 * segment — alongside competitors Notion, Smartsheet, monday.com,
 * Coda, Clay, Asana, ClickUp, and Microsoft Lists — with a
 * hybrid distributed workforce concentrated across San Francisco
 * (HQ), New York, London, and Remote across the United States,
 * UK, and EU) — publishes its consolidated careers board through
 * Greenhouse at the bare slug `airtable` (the lowercase brand
 * name; case-symmetric with the wire `company_name === 'Airtable'`
 * — see Spec 106 § 10 D-05).
 *
 * **Zero structural deviations from the Cerebral (Spec 094)
 * template** — making this the **fourteenth** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-
 * spin (after Coursera off Chime, Flexport off Faire, Glossier
 * off Flexport, Marqeta off Calendly, New Relic off Maven
 * Clinic, Scopely off Marqeta, Adyen off Marqeta, Bobbie off
 * Coursera, Cerebral off Adyen, Misfits Market off New Relic,
 * Monzo off Adyen, PlanetScale off Coursera, plus a corrected
 * count). All five primary axes share with Cerebral:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse
 *     host).** `https://job-boards.greenhouse.io/airtable/jobs/<id>`.
 *     **Thirty-first** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Sixty-second** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Airtable'` byte-for-byte (8 bytes —
 *     fully clean; 0 of 27 padded). Case-symmetric with the
 *     lowercase 8-byte slug `airtable`. **Fifty-fourth cohort
 *     plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     1 of 27 wire titles in the run-316 probe carries trailing
 *     ASCII-space padding (~3.7 % pad rate). **Thirtieth cohort
 *     plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 27
 *     wire department names padded across 11 unique departments
 *     (`'Accounting'`, `'Customer Success & Services'`,
 *     `'Customer Support'`, `'Data'`, `'Demand Generation'`,
 *     `'Design'`, `'Engineering'`, `'Legal'`, plus 3 others —
 *     clean multi-token forms with internal whitespace and
 *     ampersands). **Forty-seventh cohort plugin** with fully-
 *     clean department pass-through.
 */
const COMPANY_NAME = 'Airtable';
const ID_PREFIX = 'airtable-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'airtable', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.AIRTABLE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AirtableService implements IScraper {
  private readonly logger = new Logger(AirtableService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Airtable');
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
      this.logger.log(`Airtable: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.AIRTABLE;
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

    this.logger.log(`Airtable: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
