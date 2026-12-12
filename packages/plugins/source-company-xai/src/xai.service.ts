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
 * xAI Corp. — operator of the **dominant frontier-AI / Grok
 * platform pioneered around the unfiltered conversational-AI +
 * X.com-realtime-data-feed integration model** (founded by Elon
 * Musk, Igor Babuschkin, Tony Wu, Greg Yang, Christian Szegedy,
 * and others in March 2023; raised ~$24B+ across rounds at
 * peak ~$200B valuation in 2025–2026 led by Andreessen Horowitz,
 * Sequoia, Valor Equity, BlackRock, and Saudi PIF; merged
 * operationally with X (formerly Twitter) in March 2025; ships
 * the Grok consumer / Grok Pro / Grok for Government /
 * Grok-3 / Grok-4 / Grok Imagine product line plus the Memphis
 * "Colossus" GPU supercluster and the Macrohard enterprise-AI
 * SaaS — alongside competitors OpenAI, Anthropic, Google
 * DeepMind, Meta AI, and Mistral — with a workforce
 * concentrated across San Francisco / Palo Alto, Memphis TN
 * (Colossus data center), and Remote across the United States)
 * — publishes its consolidated careers board through Greenhouse
 * at the bare slug `xai` (the lowercase concatenated brand-stem;
 * case-asymmetric with the wire `company_name === 'xAI'` mixed-
 * case 3-byte form — see Spec 105 § 10 D-05).
 *
 * **One structural deviation from the Adyen (Spec 090)
 * template** — D-09 sub-axis (xAI's mixed-case TWO-cap-at-
 * indices-1/2 wire form `'xAI'` vs Adyen's case-symmetric
 * 5-byte `'Adyen'`).
 *
 *   1. **D-09 — brand-name trim omitted with FIRST-COHORT
 *      mixed-case TWO-CAP-at-1/2 short wire form.** Wire
 *      `company_name === 'xAI'` byte-for-byte (3 bytes — fully
 *      clean; 0 of 249 padded). Slug `xai` is 3 bytes lowercase;
 *      case-asymmetric at TWO byte indices — `'A'` vs `'a'` at
 *      index 1 AND `'I'` vs `'i'` at index 2. **First cohort
 *      observation of TWO-cap mixed-case with LOWERCASE first
 *      letter and UPPERCASE last two letters in a compact 3-byte
 *      form** — distinct from prior TWO-cap forms in SoFi
 *      (Spec 102, caps at 0/2 — uppercase first + uppercase
 *      mid) and StockX (Spec 103, caps at 0/5 — uppercase
 *      first + uppercase last). xAI inverts the first-letter
 *      cap convention, mirroring iPhone-style branding. **Fifty-
 *      third cohort plugin to omit D-09**.
 *
 * Shared with Adyen:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse
 *     host).** `https://job-boards.greenhouse.io/xai/jobs/<id>`.
 *     **Thirtieth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Sixty-first** plugin to apply D-08.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     18 of 249 wire titles in the run-315 probe carry trailing
 *     ASCII-space padding (~7.2 % pad rate — close to Adyen's
 *     ~10 % rate). **Twenty-ninth cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 249
 *     wire department names padded across 24 unique departments
 *     (`'Data Center'`, `'Design'`, `'Engineering'`, `'Finance'`,
 *     `'Financial'`, `'Grok for Government'`, `'Human Data'`,
 *     `'Information Security'`, plus 16 others — clean multi-
 *     token forms with internal whitespace). **Forty-sixth
 *     cohort plugin** with fully-clean department pass-through.
 */
const COMPANY_NAME = 'xAI';
const ID_PREFIX = 'xai-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'xai', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.XAI,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class XaiService implements IScraper {
  private readonly logger = new Logger(XaiService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape xAI');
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
      this.logger.log(`xAI: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.XAI;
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

    this.logger.log(`xAI: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
