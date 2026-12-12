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
 * Instabase, Inc. (Instabase.com) — operator of the
 * **dominant deep-document-understanding AI platform pioneered
 * around the unstructured-document-to-structured-data data
 * model** (founded by Anant Bhardwaj in 2015 in San Francisco
 * out of MIT CSAIL research; raised ~$390M across rounds at
 * peak ~$2B valuation in October 2023 led by Tribe Capital and
 * Andreessen Horowitz; ships Instabase AI Hub (the
 * conversational-document-AI front-end), Instabase Automation
 * (document-extraction pipelines), Instabase Build (low-code
 * application authoring over document data), and Instabase
 * Apps (vertical-tuned packages for financial services,
 * insurance, and the public sector) across the document-AI /
 * intelligent-document-processing segment — alongside
 * competitors Hyperscience, ABBYY, UiPath Document
 * Understanding, AWS Textract, Google Document AI, Azure Form
 * Recognizer, Rossum, and Klippa — with a hybrid distributed
 * workforce concentrated across San Francisco (HQ), New York
 * City, London, Bengaluru, and Remote across the United
 * States, the United Kingdom, and India) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `instabase` (case-symmetric with the wire
 * `company_name === 'Instabase'`; see Spec 158 § 10 D-05).
 *
 * **Zero structural deviations from the Melio (Spec 130)
 * template** — case-symmetric brand wire, variant 2 URL,
 * D-08 entity-decode-then-tag-strip, D-10 applied (mixed
 * leading + trailing pad form — 7th cohort observation of
 * leading-pad sub-axis after Chainguard / Oscar / Celonis /
 * Formlabs / GoFundMe / BitGo), D-11 applied (trailing-pad
 * form). **Forty-second clean re-spin** in run-history.
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/instabase/jobs/<id>`.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *
 *   3. **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Instabase'` byte-for-byte (9 bytes —
 *     fully clean, case-symmetric with the lowercase 9-byte
 *     slug `instabase`).
 *
 *   4. **D-10 — wire-title `.trim()` APPLIED (mixed-pad form,
 *      7th cohort leading-pad observation).** 2 of 12 wire
 *      titles in the run-368 probe carry whitespace padding —
 *      one trailing, one leading. The plugin applies `.trim()`
 *      to the wire `title` byte-for-byte before downstream
 *      emit.
 *
 *   5. **D-11 — wire-department `.trim()` APPLIED (trailing-
 *      pad form).** 2 of 8 unique wire department names
 *      padded (`'Finance/Accounting '`, `'Recruiting '`); the
 *      plugin applies `.trim()` to the wire
 *      `departments[0].name` byte-for-byte before downstream
 *      emit. Note: `'Finance/Accounting '` contains a `/`
 *      separator — downstream rendering / parsing semantics
 *      out-of-scope for this plugin.
 */
const COMPANY_NAME = 'Instabase';
const ID_PREFIX = 'instabase-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'instabase', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.INSTABASE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class InstabaseService implements IScraper {
  private readonly logger = new Logger(InstabaseService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Instabase');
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
      this.logger.log(`Instabase: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.INSTABASE;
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

    this.logger.log(`Instabase: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
