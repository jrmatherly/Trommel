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
 * Contentful GmbH (Contentful AG) — operator of the **dominant
 * API-first headless-CMS / composable-content platform
 * pioneered around the structured-content-as-a-service data
 * model** (founded by Sascha Konietzke, Paolo Negri, and
 * Rouven Westphal in 2013 in Berlin, Germany; raised ~$330M
 * across rounds at peak ~$3B valuation in July 2021 led by
 * Tiger Global Management; ships Contentful Composable
 * Content Platform (headless CMS), Contentful Studio (visual
 * editor), Contentful Apps Framework, Contentful Live Preview,
 * and Compose + Launch app integrations across the headless-
 * CMS / composable-content / digital-experience-platform
 * segment — alongside competitors Sanity, Strapi, Storyblok,
 * Adobe Experience Manager, Sitecore, and Hygraph (formerly
 * GraphCMS) — with a hybrid distributed workforce concentrated
 * across Berlin (HQ), Denver, San Francisco, London, Aveiro
 * (Portugal), and Remote across the United States, Germany,
 * the United Kingdom, Portugal, the European Union, and
 * Canada) — publishes its consolidated careers board through
 * Greenhouse at the bare slug `contentful` (case-symmetric
 * with the wire `company_name === 'Contentful'`; see Spec 124
 * § 10 D-05).
 *
 * **Zero structural deviations from the Checkr (Spec 123)
 * template** — making this the **twenty-seventh** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. All five primary axes share with Checkr:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/contentful/jobs/<id>`.
 *     **Forty-third** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Eightieth** plugin to apply D-08 — the cohort crosses
 *     the 80-plugin D-08-application threshold at this run.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Contentful'` byte-for-byte (10 bytes
 *     — fully clean, case-symmetric with the lowercase 10-byte
 *     slug `contentful`). **Seventy-first cohort plugin to
 *     omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     8 of 108 wire titles in the run-334 probe carry trailing
 *     ASCII-space padding (~7.4 % pad rate; e.g. `'Manager,
 *     Security Engineering '`, `'Manager, Security Engineering
 *     (Corporate Systems) '`). All trailing-only. **Forty-
 *     sixth cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 108
 *     wire department names padded across 9 unique departments
 *     (`'Customer Experience'`, `'Engineering'`, `'Finance'`,
 *     `'IT'`, `'Marketing'`, `'Partnerships'`, `'Product'`,
 *     `'Sales'`, `'Security'` — clean multi-token forms with
 *     internal whitespace). **Sixty-fourth cohort plugin**
 *     with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Contentful';
const ID_PREFIX = 'contentful-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'contentful', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CONTENTFUL,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ContentfulService implements IScraper {
  private readonly logger = new Logger(ContentfulService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Contentful');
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
      this.logger.log(`Contentful: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CONTENTFUL;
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

    this.logger.log(`Contentful: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
