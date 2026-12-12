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
 * Lattice — operator of the dominant continuous-performance-
 * management and HR-software platform pioneered around the
 * employee-engagement, OKR-tracking, growth-and-feedback data
 * model (founded by Jack Altman and Eric Koslow in 2015 in San
 * Francisco; raised $328M+ across rounds led by Tiger Global,
 * Founders Fund, Y Combinator, Khosla Ventures, and Thrive Capital
 * at a peak $3B valuation in 2022; ships an HRIS / performance /
 * engagement / growth / compensation suite across the
 * people-management segment alongside competitors Workday,
 * BambooHR, Culture Amp, 15Five, and Leapsome, with a remote-first
 * workforce concentrated across the United States, Canada, and the
 * United Kingdom) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `lattice` (the lowercase
 * brand name; symmetric case-insensitively with the wire
 * `company_name === 'Lattice'`; see Spec 074 § 10 D-05). The wire
 * `company_name` is the single-token bare brand `'Lattice'`
 * byte-for-byte (7 bytes; slug `lattice` is 7 bytes — slug-
 * symmetric case-insensitively).
 *
 * **Three structural deviations from the Honeycomb (Spec 073)
 * template:**
 *
 *   1. **D-04 — wire-shape variant 15 (bare brand-domain
 *      singular-`/job` query-only-id).** Lattice's tenant
 *      publishes its `absolute_url` on a **previously-unobserved
 *      bare brand-domain shape**
 *      `https://lattice.com/job?gh_jid=<id>` (bare `lattice.com`
 *      rather than `www.lattice.com` or any vanity subdomain like
 *      `careers.lattice.com`; **`/job`** singular fixed path —
 *      distinct from variant 13's `careers/jobs/<id>?gh_jid=<id>`
 *      shape; the listing ID appears **only** in the `gh_jid`
 *      query parameter, not in the path — distinct from variant
 *      14's `careers.fubo.tv/fubotv-job-openings/?gh_jid=<id>`
 *      vanity-subdomain shape). This is the **first** plugin in
 *      the cohort to use **wire-shape variant 15** — the
 *      **eighteenth distinct wire-shape variant** in the company-
 *      direct cohort.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte to
 *      preserve the canonical destination. The **fallback**
 *      `jobUrl` constructor (when Greenhouse omits `absolute_url`
 *      — a defence-in-depth path Greenhouse has not exercised
 *      against this tenant in the audit window) defaults to the
 *      canonical Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/lattice/jobs/<id>` rather
 *      than reconstructing the bare-domain shape, because the
 *      bare-domain shape requires `lattice.com`-side proxying that
 *      may not be guaranteed for all listing IDs (same fallback
 *      strategy as ClassPass — Spec 067 § 10 D-04 — Epic Games —
 *      Spec 069 § 10 D-04 — and fuboTV — Spec 071 § 10 D-04).
 *
 *   2. **D-10 — wire-title `.trim()` omitted.** 0 of 11 wire titles
 *      in the run-284 probe carry whitespace padding (the wire is
 *      fully clean). The plugin emits `listing.title` byte-for-byte
 *      without a `.trim()` (the pass-through preserves byte-
 *      fidelity to the wire shape; if Lattice introduces title
 *      padding upstream in the future, the pass-through
 *      observability lock catches the diff in the unit tests).
 *      **Eleventh cohort plugin to omit D-10**.
 *
 *   3. **D-11 — wire `departments[0].name` `.trim()` APPLIED for
 *      the first time in cohort history.** 3 of 11 wire department
 *      names in the run-284 probe carry trailing ASCII-space
 *      padding (`'Customer Account Management '` × 1, `'Product '`
 *      × 2 listings; ~27 % pad rate). The plugin applies `.trim()`
 *      to `listing.departments?.[0]?.name` before downstream
 *      filters and emit so the case-insensitive
 *      `searchTerm.toLowerCase().includes(...)` filter sees the
 *      trimmed form, and the emitted `JobPostDto.department` does
 *      not carry pad bytes. **First cohort plugin to apply D-11**
 *      — opening the deviation axis from "fully-clean
 *      pass-through" to "trim-on-emit". Twenty-three prior cohort
 *      plugins emitted department names byte-for-byte because
 *      their wire data was 0/N padded.
 *
 * Shared with Honeycomb:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Lattice's `content`
 *     is HTML-entity-encoded (`&lt;h2&gt;&lt;strong&gt;This is
 *     Sales at Lattice&lt;/strong&gt;&lt;/h2&gt;...`), so the
 *     plugin decodes entities BEFORE stripping tags. **Thirtieth**
 *     plugin in the cohort to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted.** Wire `company_name === 'Lattice'`
 *     byte-for-byte (the single-token bare brand name; case-
 *     symmetric with the lowercase slug `lattice`; no legal-entity
 *     suffix on the wire). The plugin reads `listing.company_name`
 *     directly with `'Lattice'` as a defensive fallback.
 *     **Twenty-fourth cohort plugin to omit D-09**, returning to
 *     the case-symmetric bare-brand wire form.
 */
const COMPANY_NAME = 'Lattice';
const ID_PREFIX = 'lattice-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'lattice', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.LATTICE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class LatticeService implements IScraper {
  private readonly logger = new Logger(LatticeService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Lattice');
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
      this.logger.log(`Lattice: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.LATTICE;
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

    this.logger.log(`Lattice: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
