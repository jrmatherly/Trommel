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
 * Anteris Technologies — Structural heart medical device company developing the DurAVR biomimetic transcatheter aortic valve..
 *
 * Anteris Technologies (Anteris Technologies Global Corp.; NASDAQ/ASX:
 * AVR) is a structural heart medical device company developing
 * transcatheter heart valve technology for the treatment of aortic
 * stenosis. Its lead product is the DurAVR transcatheter heart valve,
 * a biomimetic, balloon-expandable valve built from its patented ADAPT
 * anti-calcification tissue, currently in clinical trials and not yet
 * approved for commercial sale. Founded in Australia, the company
 * maintains significant operations in the Minneapolis, Minnesota area
 * along with sites in Europe and Australia. Hiring spans clinical and
 * regulatory affairs, quality, R&D, tech operations, and corporate
 * functions.
 *
 * Sector: Medical Devices (Structural Heart / Cardiovascular). HQ: Minneapolis, Minnesota, United States (founded in Australia).
 *
 * Highlights:
 *   - Lead product: DurAVR transcatheter heart valve (THV), a
 *     single-piece biomimetic, balloon-expandable valve for aortic
 *     stenosis
 *   - Proprietary ADAPT anti-calcification bovine tissue technology
 *     and ComASUR delivery system
 *   - Dual-listed on NASDAQ and ASX under ticker AVR; founded in
 *     Australia with a major presence in Minneapolis
 *   - Devices are investigational and in clinical trials (e.g., the
 *     global pivotal PARADIGM Trial), not yet cleared for commercial
 *     sale
 *   - Hiring across Clinical, Regulatory, Quality, R&D, Tech Ops, and
 *     Corporate functions, with sites in Minnesota, Geneva, Australia,
 *     and remote EU
 *
 * Source profile (Spec 274):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/anteristech/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Anteris Technologies'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 10 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Anteris Technologies';
const ID_PREFIX = 'anteristech-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'anteristech', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ANTERISTECH,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AnteristechService implements IScraper {
  private readonly logger = new Logger(AnteristechService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Anteris Technologies');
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
      this.logger.log(`Anteris Technologies: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ANTERISTECH;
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

    this.logger.log(`Anteris Technologies: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
