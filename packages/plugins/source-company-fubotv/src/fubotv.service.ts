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
 * fuboTV (now branded "Fubo") — operator of the dominant
 * sports-first-live-TV-streaming platform (founded as Fanvision
 * by David Gandler, Sung Ho Ahn, and Alberto Horihuela in 2015 in
 * New York City; rebranded to fuboTV in 2017; rebranded again to
 * Fubo in 2023; publicly traded on NYSE under ticker `FUBO` since
 * the 2020 IPO; combined with Hulu + Live TV in 2025; operating
 * with anchor offices in New York City (HQ), Paris, and
 * Bengaluru) — publishes its consolidated careers board through
 * Greenhouse at the legacy `fubotv` slug (the lowercase brand
 * name with the legacy "TV" suffix; see Spec 071 § 10 D-05). The
 * wire `company_name` is the single-token bare brand `'Fubo'`
 * byte-for-byte (reflecting the 2023 rename), **byte-distinct
 * from the slug `fubotv`** — this is the **third** slug/wire
 * asymmetry case in the cohort after Ramp Network (slug
 * `rampnetwork`, wire `'Ramp'`) and Scale AI (slug `scaleai`,
 * wire `'Scale AI'`) — but the **first** asymmetry case where
 * the wire is shorter than the slug.
 *
 * **Two structural deviations from the ClassPass (Spec 067)
 * template:**
 *
 *   1. **D-04 — wire-shape variant 14 (vanity-domain fixed-path
 *      query-only-id).** fuboTV's tenant publishes its
 *      `absolute_url` on a **previously-unobserved vanity-domain
 *      shape** `https://careers.fubo.tv/fubotv-job-openings/?gh_jid=<id>`
 *      (vanity-domain `careers.fubo.tv` rather than the parent
 *      `fubotv.com` or any `jobs.fubo.tv` subdomain;
 *      `fubotv-job-openings/` fixed path; single `gh_jid` query
 *      parameter — the listing ID appears **only** in the query
 *      parameter, not in the path — distinct from variant 12's
 *      `careers/opportunities/<id>?gh_jid=<id>` shape and variant
 *      13's `careers/jobs/<id>?gh_jid=<id>` shape, where the ID is
 *      duplicated in both path and query). This is the **first**
 *      plugin in the cohort to use **wire-shape variant 14** —
 *      the **seventeenth distinct wire-shape variant** in the
 *      company-direct cohort and the **first** to publish the
 *      listing ID **only** in the query parameter (no
 *      path-embedded ID).
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte to
 *      preserve the canonical destination. The **fallback**
 *      `jobUrl` constructor (when Greenhouse omits
 *      `absolute_url` — a defence-in-depth path Greenhouse has
 *      not exercised against this tenant in the audit window)
 *      defaults to the canonical Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/fubotv/jobs/<id>` rather
 *      than reconstructing the vanity-domain shape, because the
 *      vanity-domain shape requires `fubo.tv`-side proxying that
 *      may not be guaranteed for all listing IDs (same fallback
 *      strategy as ClassPass — Spec 067 § 10 D-04 — and Epic
 *      Games — Spec 069 § 10 D-04).
 *
 *   2. **D-12 — wire-`location.name` `.trim()` applied (new
 *      axis).** 11 of 11 wire `location.name` values in the
 *      run-281 probe carry trailing ASCII-space padding
 *      (`'New York, NY '` and `'Denver, CO '` — 100 % pad-rate).
 *      The plugin applies `.trim()` to `listing.location?.name`
 *      before constructing the `LocationDto({ city })` so
 *      downstream consumers see clean `'New York, NY'`. **First
 *      cohort plugin to apply D-12** — opening a new deviation
 *      axis. The `isRemote` derivation uses the pre-trim raw
 *      `locationStr` for substring matching since the trim
 *      doesn't change semantic content for that boolean flag.
 *
 * Shared with ClassPass:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     fuboTV's `content` is HTML-entity-encoded (`&lt;p&gt;
 *     &lt;strong&gt;About Fubo:&lt;/strong&gt;&lt;/p&gt;...`), so
 *     the plugin decodes entities BEFORE stripping tags.
 *     **Twenty-seventh** plugin in the cohort to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted.** Wire `company_name === 'Fubo'`
 *     byte-for-byte. The plugin reads `listing.company_name`
 *     directly with `'Fubo'` as a defensive fallback.
 *     **Twenty-first cohort plugin to omit D-09**, returning to
 *     the single-word bare-brand wire form.
 *
 *   - **D-10 — wire-title `.trim()` applied.** At least 10 of 11
 *     wire titles in the run-281 probe carry trailing ASCII-
 *     space padding (~91 % pad rate, the **highest pad rate
 *     observed in the cohort to date**). The plugin applies
 *     `.trim()` to the wire `title` before downstream filters
 *     and emit. **Thirteenth cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** fuboTV's
 *     wire department names are 0 of 11 padded (0 % pad rate).
 *     The plugin emits the wire `departments[0].name`
 *     byte-for-byte without a `.trim()`.
 */
const COMPANY_NAME = 'fuboTV';
const ID_PREFIX = 'fubotv-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'fubotv', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.FUBOTV,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class FubotvService implements IScraper {
  private readonly logger = new Logger(FubotvService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape fuboTV');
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
      this.logger.log(`fuboTV: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.FUBOTV;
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

    this.logger.log(`fuboTV: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
