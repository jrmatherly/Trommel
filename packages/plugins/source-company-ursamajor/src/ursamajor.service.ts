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
 * Ursa Major — Ursa Major designs and manufactures advanced rocket engines and propulsion systems for space launch, hypersonics, and missile/defense applications..
 *
 * Ursa Major (legally Ursa Major Technologies) is an American
 * aerospace company founded in 2015 by Joe Laurienti, a former SpaceX
 * and Blue Origin propulsion engineer. It positions itself as an
 * independent supplier of advanced, additively-manufactured rocket
 * engines and solid rocket motors for space launch, hypersonic
 * vehicles, and missile/defense systems. Its flagship products include
 * the Hadley and Ripley liquid-fuel engines. The careers board
 * location (Berthoud, Colorado) and sample roles (Chief Engineer,
 * Vehicle; Buyer II; Accounts Payable Coordinator II) are consistent
 * with a Colorado-based hardware/manufacturing aerospace company.
 *
 * Sector: Aerospace & Defense / Rocket Propulsion. HQ: Berthoud, Colorado, USA.
 *
 * Highlights:
 *   - Founded in 2015 by Joe Laurienti (ex-SpaceX, ex-Blue Origin);
 *     headquartered in Berthoud, Colorado
 *   - Develops liquid-fuel rocket engines (Hadley ~5,000 lbf, Ripley)
 *     using oxygen-rich staged combustion and 3D-printed (additive)
 *     manufacturing
 *   - Serves space launch, hypersonics, and missile/defense propulsion
 *     markets; markets itself as an independent U.S. engine supplier
 *   - Hadley engine achieved flight and qualified for both hypersonic
 *     and space-launch applications
 *   - Customer base spans commercial space and government/defense
 *     programs
 *
 * Source profile (Spec 801):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/ursamajor/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Ursa Major'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 43 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Ursa Major';
const ID_PREFIX = 'ursamajor-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'ursamajor', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.URSA_MAJOR,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class UrsaMajorService implements IScraper {
  private readonly logger = new Logger(UrsaMajorService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Ursa Major');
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
      this.logger.log(`Ursa Major: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.URSA_MAJOR;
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

    this.logger.log(`Ursa Major: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
