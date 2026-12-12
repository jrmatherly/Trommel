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
 * Apogee Therapeutics — Clinical-stage biotech developing extended half-life antibodies for inflammatory and immune diseases..
 *
 * Apogee Therapeutics, Inc. (NASDAQ: APGE) is a clinical-stage
 * biotechnology company, incorporated in 2022 and headquartered in
 * Waltham, Massachusetts. It develops half-life-extended monoclonal
 * antibodies for inflammatory and immunology (I&I) indications such as
 * atopic dermatitis, asthma, eosinophilic esophagitis, and COPD. Its
 * lead program, zumilokibart (APG777), is an anti-IL-13 antibody in
 * Phase 2/3 development, alongside combination and additional antibody
 * candidates. The company hires remotely across research, biometrics,
 * clinical development, clinical operations, technical operations, and
 * quality functions.
 *
 * Sector: Biotechnology / Pharmaceuticals. HQ: Waltham, Massachusetts, USA.
 *
 * Highlights:
 *   - Lead candidate zumilokibart (APG777), an anti-IL-13 monoclonal
 *     antibody for atopic dermatitis
 *   - Focus on inflammatory and immunology (I&I) indications: atopic
 *     dermatitis, asthma, eosinophilic esophagitis, COPD
 *   - Publicly traded on NASDAQ under ticker APGE; IPO in 2023
 *   - Pipeline of combination and standalone antibody programs (e.g.,
 *     APG279, APG273, APG808) using half-life-extension engineering
 *   - Hiring remotely across research, biometrics, clinical
 *     development, clinical operations, tech ops, and quality
 *     assurance
 *
 * Source profile (Spec 286):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/apogeetherapeutics/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Apogee Therapeutics'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 35 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Apogee Therapeutics';
const ID_PREFIX = 'apogeetherapeutics-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'apogeetherapeutics', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.APOGEETHERAPEUTICS,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ApogeetherapeuticsService implements IScraper {
  private readonly logger = new Logger(ApogeetherapeuticsService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Apogee Therapeutics');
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
      this.logger.log(`Apogee Therapeutics: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.APOGEETHERAPEUTICS;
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

    this.logger.log(`Apogee Therapeutics: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
