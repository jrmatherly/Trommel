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
 * PlanetScale, Inc. — operator of the **dominant Vitess-based
 * MySQL-compatible serverless-database platform pioneered around
 * the schema-branching / non-blocking-migration / horizontally-
 * scalable database-as-a-service data model** (founded by Sam
 * Lambert, Jiten Vaidya, and Sugu Sougoumarane in 2018 in
 * California, all three former YouTube / Slack engineers who
 * created the open-source Vitess clustering layer that
 * originally scaled YouTube's MySQL footprint; raised ~$166M
 * across rounds at peak ~$1.1B valuation in May 2022 led by
 * Kleiner Perkins; ships PlanetScale (MySQL serverless),
 * PlanetScale for Postgres (Postgres serverless preview), and
 * the Boost / Insights observability stack across the
 * managed-MySQL / serverless-database segment — alongside
 * competitors Neon, Aiven, Supabase, AWS Aurora Serverless,
 * and Cockroach Labs — with a fully-distributed remote-first
 * workforce concentrated in the United States) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `planetscale` (the lowercase concatenated brand-name;
 * case-symmetric with the wire `company_name === 'PlanetScale'`
 * PascalCase concat — same byte-count (11 bytes) but byte-
 * distinct via case alone at byte index 6 — see Spec 101 § 10
 * D-05).
 *
 * **Zero structural deviations from the Coursera (Spec 068)
 * template** — making this the **thirteenth** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-
 * spin (after Coursera off Chime, Flexport off Faire, Glossier
 * off Flexport, Marqeta off Calendly, New Relic off Maven
 * Clinic, Scopely off Marqeta, Adyen off Marqeta, Bobbie off
 * Coursera, Cerebral off Adyen, Misfits Market off New Relic,
 * Monzo off Adyen, plus a corrected count). All five primary
 * axes share with Coursera:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse
 *     host).** `https://job-boards.greenhouse.io/planetscale/jobs/<id>`.
 *     **Twenty-eighth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Fifty-seventh** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with PascalCase same-
 *     byte-count case-asymmetry.** Wire `company_name ===
 *     'PlanetScale'` byte-for-byte (11 bytes, PascalCase concat;
 *     same byte-count as the lowercase 11-byte slug `planetscale`
 *     but byte-distinct via case alone at byte index 6 — `'S'`
 *     vs `'s'`). Same case-only-asymmetric same-byte-count
 *     shape as DataCamp (Spec 075) and HelloFresh (Spec 097).
 *     0 of 6 padded. **Fiftieth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 6 wire
 *     titles in the run-311 probe carry whitespace padding
 *     (`'Brand Designer'`, `'Developer Educator'`, `'Enterprise
 *     Support Engineer'`, `'Software Engineer - Information
 *     Security'`, `'Software Engineer - Infrastructure'`,
 *     `'Solutions Engineer'`). **Twentieth cohort plugin to
 *     omit D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 6
 *     wire department names padded (`'Customer Engineering'`,
 *     `'Engineering'`, `'Marketing'`, `'Sales'` — clean multi-
 *     token forms). **Forty-third cohort plugin** with fully-
 *     clean department pass-through.
 */
const COMPANY_NAME = 'PlanetScale';
const ID_PREFIX = 'planetscale-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'planetscale', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.PLANETSCALE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class PlanetScaleService implements IScraper {
  private readonly logger = new Logger(PlanetScaleService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape PlanetScale');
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
      this.logger.log(`PlanetScale: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.PLANETSCALE;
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

    this.logger.log(`PlanetScale: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
