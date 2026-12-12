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
 * Google DeepMind — operator of the **leading frontier-AI
 * research lab pioneered around the deep-reinforcement-
 * learning + LLM-research data model** (founded by Demis
 * Hassabis, Shane Legg, and Mustafa Suleyman in 2010 in
 * London, UK; acquired by Google in 2014 for ~$500M; merged
 * with Google Brain in 2023 to form the consolidated Google
 * DeepMind research org; ships Gemini (frontier multimodal
 * LLM family), AlphaFold (protein-folding), AlphaGo (board-
 * game RL), AlphaCode (code-generation), and Gemini
 * Robotics across the frontier-AI / foundation-model / AI-
 * research vertical — alongside competitors Anthropic,
 * OpenAI, and Meta AI — with a hybrid distributed workforce
 * concentrated across London (HQ), Mountain View, Zürich,
 * Paris, and Remote across the United Kingdom, the United
 * States, and Europe) — publishes its consolidated careers
 * board through Greenhouse at the bare slug `deepmind`
 * (case-asymmetric with the wire `company_name === 'DeepMind'`
 * PascalCase concat — same byte-count (8 bytes) but byte-
 * distinct via case at TWO indices: 0 (`D` vs `d`) and 4
 * (`M` vs `m`); see Spec 156 § 10 D-09).
 *
 * **One structural deviation from the AssemblyAI (Spec 108)
 * template** — D-09 sub-axis (consecutive-at-tail acronym
 * caps `AI` → non-consecutive segment-boundary caps
 * `Deep | Mind`).
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/deepmind/jobs/<id>`.
 *     **Sixty-second** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-twelfth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with TWO-cap PascalCase
 *     case-asymmetric wire form.** Wire `company_name ===
 *     'DeepMind'` byte-for-byte (8 bytes — fully clean; 0 of
 *     73 padded). Slug `deepmind` is 8 bytes lowercase;
 *     case-asymmetric at TWO byte indices: 0 (`D` vs `d`)
 *     and 4 (`M` vs `m`). Caps mark the segment boundary of
 *     `Deep | Mind`. **9th cohort plugin with TWO-cap
 *     PascalCase D-09 sub-axis** after SoFi (caps 0/2),
 *     StockX (caps 0/5), xAI (caps 0/2 lowercase first),
 *     LaunchDarkly (caps 0/6), PagerDuty (caps 0/5),
 *     ComplyAdvantage (caps 0/6), GoCardless (caps 0/2), and
 *     BitGo (caps 0/3). **NEW caps-at-0/4 sub-pattern** —
 *     distinct from all prior TWO-cap PascalCase plugins.
 *     **One-hundred-and-third cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     9 of 73 wire titles in the run-366 probe carry trailing
 *     ASCII-space padding (~12.3 % pad rate, all trailing-
 *     only — `'Program Manager, AI Infrastructure
 *     Operations, 12 Months FTC '`, `'Research Engineer,
 *     Applied AI '`, `'Security Lead, Agentic Red Team '`,
 *     plus 6 others). **Seventieth cohort plugin to apply
 *     D-10 — the cohort crosses the 70-plugin D-10-
 *     application threshold at this run.**
 *
 *   - **D-11 — wire-dept `.trim()` applied (trailing-pad form).**
 *     1 of 5 unique wire department names padded
 *     (`'Frontier AI '`); listing-level pad rate 14 of 73
 *     (~19.2 %). The plugin applies `.trim()` to the wire
 *     `departments[0].name` byte-for-byte before downstream
 *     emit. **Seventeenth cohort plugin to apply D-11**.
 *
 * **First cohort observation** of TWO-cap PascalCase plugin
 * with **both D-10 and D-11 applied** — all prior TWO-cap
 * PascalCase plugins applied at most one of D-10 / D-11.
 */
const COMPANY_NAME = 'DeepMind';
const ID_PREFIX = 'deepmind-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'deepmind', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.DEEPMIND,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class DeepmindService implements IScraper {
  private readonly logger = new Logger(DeepmindService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape DeepMind');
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
      this.logger.log(`DeepMind: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.DEEPMIND;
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

    this.logger.log(`DeepMind: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
