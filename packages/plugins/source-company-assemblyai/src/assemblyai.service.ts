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
 * AssemblyAI, Inc. — operator of the **dominant developer-API
 * speech-to-text + speech-AI platform pioneered around the
 * Universal-2 / Universal Streaming low-latency transcription
 * data model** (founded by Dylan Fox in 2017 in San Francisco;
 * raised ~$165M across rounds at peak ~$700M valuation in
 * October 2024 led by Insight Partners; ships speech-to-text
 * (Universal-2 / Universal Streaming), audio intelligence
 * (sentiment, entity, summarization), and the Lemur LLM-on-
 * audio framework across the speech-AI / developer-API segment
 * — alongside competitors Deepgram, OpenAI Whisper API, Google
 * Speech-to-Text, AWS Transcribe, and Rev.ai — with a remote-
 * first distributed workforce concentrated across San Francisco
 * (HQ), New York, and Remote across the United States) —
 * publishes its consolidated careers board through Greenhouse
 * at the bare slug `assemblyai` (the lowercase concatenated
 * brand-name; case-asymmetric with the wire `company_name ===
 * 'AssemblyAI'` THREE-cap PascalCase concat — same byte-count
 * (10 bytes) but byte-distinct via case at THREE indices —
 * see Spec 108 § 10 D-05).
 *
 * **One structural deviation from the StockX (Spec 103)
 * template** — D-10 application (AssemblyAI 1/7 trailing-pad
 * applied; StockX 0/25 omitted).
 *
 *   1. **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *      1 of 7 wire titles in the run-318 probe carries trailing
 *      ASCII-space padding (~14 % pad rate). Distinct from
 *      StockX's omission. **Thirty-second cohort plugin to
 *      apply D-10**.
 *
 * Shared with StockX:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse
 *     host).** `https://job-boards.greenhouse.io/assemblyai/jobs/<id>`.
 *     **Thirty-third** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Sixty-fourth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with FIRST-COHORT
 *     PascalCase THREE-CAP same-byte-count case-asymmetric wire
 *     form.** Wire `company_name === 'AssemblyAI'` byte-for-byte
 *     (10 bytes — fully clean; 0 of 7 padded). Slug `assemblyai`
 *     is 10 bytes lowercase; case-asymmetric at THREE byte
 *     indices — `'A'` vs `'a'` at index 0, `'A'` vs `'a'` at
 *     index 8, AND `'I'` vs `'i'` at index 9. **First cohort
 *     observation of THREE-cap PascalCase same-byte-count case-
 *     asymmetry** — distinct from prior TWO-cap forms in SoFi
 *     (Spec 102, caps at 0/2), StockX (Spec 103, caps at 0/5),
 *     and xAI (Spec 105, caps at 1/2). AssemblyAI's three caps
 *     mark the {first-letter-of-Assembly} + {all-letters-of-
 *     AI} two-token camelcase concat with the second token
 *     all-uppercase — first cohort observation of an `<Brand>+AI`
 *     concat where the trailing `AI` initialism is fully-
 *     capitalized. **Fifty-fifth cohort plugin to omit D-09**.
 *
 *   - **D-11 — wire-department `.trim()` applied (trailing-pad
 *     form).** 3 of 7 listings carry `departments[0].name`
 *     records padded with single-trailing-ASCII-space form
 *     (`'Customer Experience '`, `'Product Marketing '`,
 *     `'Research '` — 3 of 5 unique department names padded;
 *     ~43 % listing-level pad rate, the **second-highest D-11
 *     pad-rate observed** in the cohort after BILL's run-302
 *     ~39.1 % — actually higher than BILL — so AssemblyAI is
 *     the **highest D-11 pad-rate observed** in the cohort to
 *     date). **Eighth cohort plugin to apply D-11** (after
 *     Lattice / DataCamp / Typeform / BILL / Dollar Shave Club
 *     / HelloFresh / StockX). **First cohort variant-2 plugin
 *     to apply BOTH D-10 and D-11 simultaneously** (HelloFresh
 *     and BILL both apply both axes but on variants 26 and 24
 *     respectively).
 */
const COMPANY_NAME = 'AssemblyAI';
const ID_PREFIX = 'assemblyai-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'assemblyai', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ASSEMBLYAI,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AssemblyAIService implements IScraper {
  private readonly logger = new Logger(AssemblyAIService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape AssemblyAI');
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
      this.logger.log(`AssemblyAI: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ASSEMBLYAI;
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

    this.logger.log(`AssemblyAI: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
