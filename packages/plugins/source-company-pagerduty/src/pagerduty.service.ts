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
 * PagerDuty, Inc. — operator of the **dominant digital-
 * operations platform pioneered around the on-call alerting /
 * incident-response / DevOps-orchestration data model**
 * (founded by Andrew Miklas, Alex Solomon, and Baskar
 * Puvanathasan in 2009 in Toronto; public on the NYSE since
 * April 2019 IPO under ticker `PD` at ~$2.8B initial valuation;
 * ships PagerDuty's Operations Cloud (Incident Response,
 * Customer Service Ops, Process Automation — Rundeck acquired
 * October 2020 for $67.5M, AIOps), Event Intelligence, and
 * Service Standards across the digital-operations / on-call-
 * alerting / incident-response / observability segment —
 * alongside competitors Opsgenie, ServiceNow IT Operations
 * Management, Splunk On-Call, Datadog Incident Management,
 * and Squadcast — with a hybrid distributed workforce
 * concentrated across San Francisco (HQ), Toronto, Atlanta,
 * London, Sydney, Tokyo, and Remote across the United States,
 * Canada, the United Kingdom, the European Union, Australia,
 * and Japan) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `pagerduty` (the
 * lowercase 9-byte slug; case-asymmetric vs the wire
 * `company_name === 'PagerDuty'` — TWO-cap PascalCase form
 * with caps at byte indices 0 and 5).
 *
 * **Zero structural deviations from the LaunchDarkly (Spec 114)
 * template** — making this the **twenty-first** Greenhouse-
 * only company-direct plugin in run-history to ship as a clean
 * re-spin. All five primary axes share with LaunchDarkly:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/pagerduty/jobs/<id>`.
 *     **Thirty-seventh** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Seventy-third** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with PascalCase TWO-cap
 *     case-asymmetric wire form.** Wire `'PagerDuty'` byte-
 *     for-byte (9 bytes; case-asymmetric vs the lowercase
 *     9-byte slug `pagerduty` at TWO byte indices: 0
 *     (`P` vs `p`) and 5 (`D` vs `d`); both UPPERCASE on the
 *     wire). **Sixty-fourth cohort plugin to omit D-09**.
 *     **Fifth cohort observation of TWO-cap PascalCase D-09
 *     sub-axis** (after SoFi caps 0/2, StockX caps 0/5, xAI
 *     caps 0/2 with lowercase first letter, LaunchDarkly caps
 *     0/6). PagerDuty's caps at 0/5 **tie StockX for second-
 *     deepest second-cap** in the cohort (LaunchDarkly retains
 *     the deepest at 0/6).
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     4 of 48 wire titles in the run-327 probe carry trailing
 *     ASCII-space padding (~8.3 % pad rate; e.g. `'Account
 *     Manager- San Francisco '`). All trailing-only. **Forty-
 *     first cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 48
 *     wire department names padded across 14 unique departments
 *     (`'Business Operations'`, `'Commercial Sales'`, `'Customer
 *     Success'`, `'Enterprise Sales'`, `'Legal'`, `'Marketing'`,
 *     `'Product Management'`, `'Professional Services'`,
 *     `'Renewals'`, `'Sales'`, plus 4 others — clean multi-
 *     token forms with internal whitespace). **Fifty-eighth
 *     cohort plugin** with fully-clean department pass-through.
 */
const COMPANY_NAME = 'PagerDuty';
const ID_PREFIX = 'pagerduty-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'pagerduty', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.PAGERDUTY,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class PagerdutyService implements IScraper {
  private readonly logger = new Logger(PagerdutyService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape PagerDuty');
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
      this.logger.log(`PagerDuty: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.PAGERDUTY;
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

    this.logger.log(`PagerDuty: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
