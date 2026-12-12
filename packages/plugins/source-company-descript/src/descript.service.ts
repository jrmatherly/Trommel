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
 * Descript, Inc. — operator of the **dominant audio-first
 * collaborative editor pioneered around the transcribe-then-
 * edit-as-text data model** (founded by Andrew Mason (Groupon
 * co-founder) in 2017 in San Francisco; raised ~$160M across
 * rounds at peak ~$553M valuation in October 2022 led by OpenAI
 * Startup Fund and Andreessen Horowitz; ships Descript audio /
 * video editor with Overdub voice cloning, Lyrebird AI,
 * Studio Sound, and the Squad collaborative review platform
 * across the audio-editor / video-editor / podcasting segment —
 * alongside competitors Riverside.fm, Adobe Audition, Apple
 * Logic Pro, and OpenAI Whisper-based tools — with a hybrid
 * distributed workforce concentrated across San Francisco
 * (HQ) and Remote across the United States) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `descript` (the lowercase brand-name; case-symmetric
 * with the wire `company_name === 'Descript'` — see Spec 112
 * § 10 D-05).
 *
 * **Zero structural deviations from the Braze (Spec 110)
 * template** — making this the **nineteenth** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-
 * spin and the **fifth** plugin to use wire-shape variant 10
 * (legacy hosted-board apex). All five primary axes share with
 * Braze:
 *
 *   - **D-04 — wire-shape variant 10 (legacy hosted-board apex).**
 *     `https://boards.greenhouse.io/descript/jobs/<id>?gh_jid=<id>`.
 *     **Fifth** plugin in the cohort to use variant 10 (after
 *     Chime, Faire, Flexport, Braze).
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Sixty-eighth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Descript'` byte-for-byte (8 bytes —
 *     fully clean; 0 of 25 padded). Case-symmetric with the
 *     lowercase 8-byte slug `descript`. **Fifty-ninth cohort
 *     plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     2 of 25 wire titles in the run-322 probe carry trailing
 *     ASCII-space padding (~8 % pad rate). **Thirty-sixth
 *     cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 25
 *     wire department names padded across 5 unique departments
 *     (`'Engineering'`, `'Finance'`, `'Marketing'`, `'Product
 *     & Design'`, `'Sales & Business Development'` — clean
 *     multi-token forms with internal whitespace and ampersands).
 *     **Fifty-third cohort plugin** with fully-clean department
 *     pass-through.
 */
const COMPANY_NAME = 'Descript';
const ID_PREFIX = 'descript-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'descript', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.DESCRIPT,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class DescriptService implements IScraper {
  private readonly logger = new Logger(DescriptService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Descript');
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
      this.logger.log(`Descript: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.DESCRIPT;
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

    this.logger.log(`Descript: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
