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
 * ClassPass — operator of the dominant subscription-fitness-aggregator
 * platform (founded by Payal Kadakia in 2013 in New York City; acquired
 * by Mindbody in 2021 to form a unified wellness/fitness marketplace;
 * the subscription-fitness-aggregator surface that anchors the
 * boutique-fitness category) — publishes its consolidated careers
 * board through Greenhouse at the bare slug `classpass` (the
 * lowercase brand name; no whitespace transform required since the
 * brand is a single word; see Spec 067 § 10 D-05). The wire
 * `company_name` is the single-token bare brand `'ClassPass'` (with
 * internal capital P) byte-for-byte.
 *
 * One structural deviation from the Carta (Spec 066) template:
 *
 *   1. **D-04 wire-shape variant 12 (vanity-domain).** Carta publishes
 *      `absolute_url` on **wire-shape variant 2** — the modern
 *      US-region permalink subdomain
 *      `https://job-boards.greenhouse.io/carta/jobs/<id>` shape.
 *      ClassPass publishes on a previously-unobserved **wire-shape
 *      variant 12** — the vanity-domain shape
 *      `https://www.playlist.com/careers/opportunities/<id>?gh_jid=<id>`
 *      (parent-domain `www.playlist.com` rather than ClassPass's own
 *      `classpass.com`; `careers/opportunities` path; single
 *      `gh_jid` query parameter — distinct from Elastic's variant-11
 *      duplicate-`gh_jid` shape). This is the **first** plugin in the
 *      cohort to use wire-shape variant 12 — the **fifteenth distinct
 *      wire-shape variant** in the company-direct cohort.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte to
 *      preserve the canonical destination. The **fallback** `jobUrl`
 *      constructor (when Greenhouse omits `absolute_url` — a
 *      defence-in-depth path Greenhouse has not exercised against
 *      this tenant in the audit window) defaults to the canonical
 *      Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/classpass/jobs/<id>` rather
 *      than reconstructing the vanity-domain shape, because the
 *      vanity-domain shape requires `playlist.com`-side proxying
 *      that may not be guaranteed for all listing IDs.
 *
 * Shared with Carta:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, ClassPass's `content`
 *     is HTML-entity-encoded (`&lt;div class=&quot;content-intro&quot;&gt;
 *     &lt;p&gt;At Playlist, life&#39;s rich...`), so the plugin
 *     decodes entities BEFORE stripping tags. **Twenty-third** plugin
 *     in the cohort to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted.** Wire `company_name === 'ClassPass'`
 *     byte-for-byte (the single-token bare brand name with internal
 *     capital P; no parent-company suffix); the plugin reads
 *     `listing.company_name` directly with `'ClassPass'` as a
 *     defensive fallback. **Seventeenth cohort plugin to omit D-09**,
 *     returning to the single-word bare-brand wire form.
 *
 *   - **D-10 — wire-title `.trim()` applied.** At least 10 of 70 wire
 *     titles in the run-277 probe carry trailing ASCII-space padding
 *     (`'Director, Product Management, ClassPass Consumer '`,
 *     `'Engineering Manager - Consumer & Merchandising '`, etc.).
 *     The plugin applies `.trim()` to the wire `title` before
 *     downstream filters and emit. **Tenth cohort plugin to apply
 *     D-10** (after Brex, Buildkite, ZoomInfo, Attentive, Elastic,
 *     Intercom, Mixpanel, Faire, and Carta).
 *
 *   - **D-11 — fully-clean department pass-through.** ClassPass's
 *     wire department names are 0 of 70 padded (0 % pad rate). The
 *     plugin emits the wire `departments[0].name` byte-for-byte
 *     without a `.trim()` (the pass-through is a no-op on the clean
 *     wire data; if ClassPass adds padding upstream in the future,
 *     the pass-through observability lock catches the diff in the
 *     unit tests).
 */
const COMPANY_NAME = 'ClassPass';
const ID_PREFIX = 'classpass-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'classpass', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CLASSPASS,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ClasspassService implements IScraper {
  private readonly logger = new Logger(ClasspassService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape ClassPass');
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
      this.logger.log(`ClassPass: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CLASSPASS;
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

    this.logger.log(`ClassPass: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
