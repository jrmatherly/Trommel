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
 * LaunchDarkly, Inc. — operator of the **dominant feature-
 * management / experimentation platform pioneered around the
 * runtime-flag-evaluation-as-a-service data model** (founded by
 * Edith Harbaugh, John Kodumal, and Ian Henderson in 2014 in
 * Oakland, California; raised ~$330M across rounds at peak ~$3B
 * valuation in 2021 led by Lightspeed Venture Partners; ships
 * LaunchDarkly's feature-flag platform, experimentation engine,
 * and observability tooling across the feature-management /
 * release-orchestration / progressive-delivery segment —
 * alongside competitors Optimizely, Split.io, ConfigCat,
 * Statsig, and AWS AppConfig — with a hybrid distributed
 * workforce concentrated across Oakland (HQ), New York, San
 * Francisco, London, and Remote across the United States, the
 * United Kingdom, and the European Union) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `launchdarkly` (the lowercase 12-byte slug; case-
 * asymmetric vs the wire `company_name === 'LaunchDarkly'` —
 * TWO-cap PascalCase form with caps at byte indices 0 and 6).
 *
 * **One structural deviation from the PlanetScale (Spec 100)
 * template** — D-10 applied (PlanetScale 0/6 padded omitted;
 * LaunchDarkly 3/45 padded ~6.7 % applied). All other axes
 * share with PlanetScale: D-04 variant 2 (canonical Greenhouse
 * host), D-08 entity-decode-then-tag-strip, D-09 omitted with
 * PascalCase case-asymmetric wire form, D-11 omitted (departments
 * fully clean).
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/launchdarkly/jobs/<id>`.
 *     **Thirty-fifth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Seventieth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with PascalCase TWO-cap
 *     case-asymmetric wire form.** Wire `'LaunchDarkly'` byte-
 *     for-byte (12 bytes; case-asymmetric vs the lowercase
 *     12-byte slug `launchdarkly` at TWO byte indices: 0
 *     (`L` vs `l`) and 6 (`D` vs `d`); both UPPERCASE on the
 *     wire). **Sixty-first cohort plugin to omit D-09**.
 *     **Fourth cohort observation of TWO-cap PascalCase D-09
 *     sub-axis** (after SoFi caps 0/2, StockX caps 0/5, xAI
 *     caps 0/2 with lowercase first letter). LaunchDarkly's
 *     caps at 0/6 are the **deepest second-cap** observed in
 *     the cohort to date (StockX previously held the deepest-
 *     second-cap at index 5).
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     3 of 45 wire titles in the run-324 probe carry trailing
 *     ASCII-space padding (~6.7 % pad rate; e.g. `'Enterprise
 *     Account Executive - Germany '`). All trailing-only.
 *     **Thirty-eighth cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 45
 *     wire department names padded across 17 unique departments
 *     (`'AI Engineering'`, `'CEO Administration'`, `'Core
 *     Engineering'`, `'Customer Success'`, `'Finance'`, `'IT'`,
 *     `'Legal'`, `'Marketing'`, `'Measure Engineering'`,
 *     `'Partnerships'`, plus 7 others — clean multi-token forms
 *     with internal whitespace and acronym suffixes).
 *     **Fifty-fifth cohort plugin** with fully-clean department
 *     pass-through.
 */
const COMPANY_NAME = 'LaunchDarkly';
const ID_PREFIX = 'launchdarkly-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'launchdarkly', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.LAUNCHDARKLY,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class LaunchdarklyService implements IScraper {
  private readonly logger = new Logger(LaunchdarklyService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape LaunchDarkly');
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
      this.logger.log(`LaunchDarkly: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.LAUNCHDARKLY;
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

    this.logger.log(`LaunchDarkly: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
