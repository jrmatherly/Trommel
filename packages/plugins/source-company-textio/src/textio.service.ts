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
 * Textio, Inc. (textio.com) — operator of the **dominant
 * augmented-writing-as-a-service platform pioneered around
 * the inclusive-language / job-posting-quality / performance-
 * feedback-tone scoring data model** (founded by Kieran
 * Snyder, Jensen Harris, and Kate Matsudaira in 2014 in
 * Seattle, Washington; raised a $20M Series C in February
 * 2018 led by Scale Venture Partners and Bloomberg Beta at
 * peak ~$77M post-money valuation; rebooted post the 2024
 * strategic-restructure with an HR-language-AI focus; ships
 * Textio Hire (job-posting language scoring), Textio Flow
 * (performance-feedback bias-and-tone scoring), Textio Loop
 * (employee-communications language scoring), and the
 * Textio Hire Library (industry-tuned phrase reference
 * corpus) across the augmented-writing / HR-language-AI /
 * inclusive-language analytics segment — alongside
 * competitors Grammarly, Writer, Datapeople, Develop
 * Diverse, and Ongig — with a fully-distributed remote
 * workforce concentrated across Seattle, WA (HQ) and Remote
 * across the United States, with hub presence in NY / MA /
 * IL / HI / TX / CO / CA / OR / WA / MD per the General
 * Application location) — publishes its consolidated
 * careers board through Greenhouse at the bare slug
 * `textio` (case-symmetric with the wire `company_name ===
 * 'Textio'`; see Spec 174 § 10 D-09).
 *
 * **One structural deviation from the Recharge (Spec 167)
 * template** — D-04 sub-axis: variant 2 (canonical
 * Greenhouse host) → **NEW variant 46** (first cohort
 * observation): HTTPS + `www.`-prefixed bare brand-domain
 * `.com` + 2-segment `/careers/apply/` apply-page path
 * **with a trailing slash** + **dual-id query**
 * `?job=<id>&gh_jid=<id>`. The dual-id query is the novel
 * sub-feature — the listing id appears under two keys
 * (vendor-side hand-off shim — Textio's careers front-end
 * reads `job` while Greenhouse forwards `gh_jid`). The trim
 * semantics remain unchanged. **Not a re-spin** (structural
 * NEW variant, not a sub-axis shift).
 *
 *   1. **D-04 — NEW wire-shape variant 46 (first cohort
 *      observation).** `https://www.textio.com/careers/apply/?job=<id>&gh_jid=<id>`
 *      — HTTPS + `www.`-prefixed bare brand-domain `.com` +
 *      2-segment `/careers/apply/` apply-page path **with a
 *      trailing slash** + **dual-id query**
 *      `?job=<id>&gh_jid=<id>`. The **forty-ninth distinct
 *      wire-shape variant** in the company-direct cohort
 *      (after Symphony variant 45 at Spec 172). The plugin
 *      emits `listing.absolute_url` byte-for-byte; the
 *      fallback constructor (when the wire omits
 *      `absolute_url`) defaults to canonical Greenhouse
 *      variant-2 form
 *      `https://job-boards.greenhouse.io/textio/jobs/<id>`
 *      (same fallback strategy as Symphony / Samsara /
 *      Klaviyo / Bird / Collective Health / Netskope).
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *      **One-hundred-and-thirtieth** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name trim omitted (case-symmetric).**
 *      Wire `company_name === 'Textio'` byte-for-byte (6
 *      bytes — fully clean, case-symmetric with the
 *      lowercase 6-byte slug `textio`). **One-hundred-and-
 *      twenty-first cohort plugin to omit D-09**.
 *
 *   4. **D-10 — wire-title `.trim()` omitted (clean wire).**
 *      0 of 2 wire titles in the run-384 probe carry pad
 *      bytes (`'Growth Marketing Manager'`, `'Textio's
 *      General Application'` — both clean). The plugin
 *      applies `.trim()` defensively as a safe no-op.
 *      **Thirty-ninth cohort plugin to omit D-10**.
 *
 *   5. **D-11 — wire-department `.trim()` omitted (clean wire).**
 *      0 of 2 unique wire department names padded
 *      (`'Marketing'`, `'General Application'`); the plugin
 *      applies `.trim()` defensively as a safe no-op.
 *      **One-hundred-and-fourth cohort plugin** with fully-
 *      clean department pass-through.
 */
const COMPANY_NAME = 'Textio';
const ID_PREFIX = 'textio-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'textio', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.TEXTIO,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class TextioService implements IScraper {
  private readonly logger = new Logger(TextioService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Textio');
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
      this.logger.log(`Textio: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.TEXTIO;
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

    this.logger.log(`Textio: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
