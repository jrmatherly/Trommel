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
 * Twist Bioscience — Twist Bioscience is a synthetic biology company that manufactures synthetic DNA and DNA-based products using a proprietary silicon-based DNA synthesis platform..
 *
 * Twist Bioscience is a synthetic biology and genomics company that
 * produces synthetic DNA on a proprietary silicon-based platform,
 * miniaturizing the chemistry of DNA synthesis to manufacture genes
 * and oligonucleotides at high throughput. Its products serve
 * customers across drug discovery, diagnostics, agriculture,
 * industrial chemicals, academic research, and DNA-based data storage.
 * Offerings include synthetic genes, oligo pools, NGS target
 * enrichment tools, antibody libraries, and biopharma discovery
 * services. The company is publicly traded and operates manufacturing
 * and commercial sites in the United States and internationally.
 *
 * Sector: Synthetic Biology / Genomics. HQ: South San Francisco, California, USA.
 *
 * Highlights:
 *   - Silicon-based DNA synthesis platform for high-throughput gene
 *     and oligo manufacturing
 *   - Headquartered in South San Francisco, California, with a
 *     manufacturing facility in Portland, Oregon
 *   - Product lines span synthetic genes, NGS tools, antibody
 *     discovery libraries, and DNA data storage
 *   - Publicly traded synthetic biology company (Nasdaq: TWST)
 *   - Global commercial presence including APAC operations
 *
 * Source profile (Spec 771):
 *   - D-04 — Greenhouse canonical hosted-board host (variant 2):
 *     `https://job-boards.greenhouse.io/twistbioscience/jobs/<id>`.
 *   - D-08 — entity-decode-then-tag-strip description pipeline.
 *   - D-09 — wire `company_name` pass-through (`'Twist Bioscience'`).
 *   - D-10 — defensive `.trim()` on wire titles (padding observed
 *     on the run-398 batch probe).
 *   - D-11 — defensive `.trim()` on wire department names.
 *
 * Probed 27 live role(s) on the run-398 batch sweep.
 */
const COMPANY_NAME = 'Twist Bioscience';
const ID_PREFIX = 'twistbioscience-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'twistbioscience', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.TWIST_BIOSCIENCE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class TwistBioscienceService implements IScraper {
  private readonly logger = new Logger(TwistBioscienceService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Twist Bioscience');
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
      this.logger.log(`Twist Bioscience: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.TWIST_BIOSCIENCE;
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

    this.logger.log(`Twist Bioscience: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
