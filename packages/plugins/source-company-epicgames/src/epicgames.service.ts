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
 * Epic Games, Inc. — operator of the dominant interactive-entertainment
 * publisher and engine vendor (founded by Tim Sweeney in 1991 in Cary,
 * North Carolina, originally as Potomac Computer Systems / Epic
 * MegaGames; rebranded to Epic Games in 1999; currently a private
 * company majority-owned by Tencent and the Sweeney family; operating
 * with anchor offices in Cary (HQ), Montreal, Vancouver, Bellevue,
 * Helsinki, Stockholm, London, and Seoul; operator of Fortnite,
 * Unreal Engine, the Epic Games Store, Bandcamp, Cubic Motion,
 * 3Lateral, Quixel, and Mediatonic) — publishes its consolidated
 * careers board through Greenhouse at the bare slug `epicgames` (the
 * lowercase brand name with the inter-word space collapsed to a
 * single token; see Spec 069 § 10 D-05). The wire `company_name` is
 * the multi-token bare brand `'Epic Games'` (with internal whitespace)
 * byte-for-byte.
 *
 * One structural deviation from the ClassPass (Spec 067) template:
 *
 *   1. **D-04 wire-shape variant 13 (vanity-domain bare-brand).**
 *      ClassPass publishes `absolute_url` on **wire-shape variant 12**
 *      — the parent-domain shape
 *      `https://www.playlist.com/careers/opportunities/<id>?gh_jid=<id>`.
 *      Epic Games publishes on a previously-unobserved **wire-shape
 *      variant 13** — the bare brand-domain shape
 *      `https://epicgames.com/careers/jobs/<id>?gh_jid=<id>` (bare
 *      `epicgames.com` rather than `www.epicgames.com`; `careers/jobs`
 *      path; single `gh_jid` query parameter — distinct from
 *      ClassPass's parent-domain `www.playlist.com/careers/opportunities/<id>?gh_jid=<id>`
 *      and Elastic's variant-11 duplicate-`gh_jid` shape). This is
 *      the **second** vanity-domain variant in the cohort (after
 *      ClassPass's variant 12) — the **sixteenth distinct wire-shape
 *      variant** in the company-direct cohort.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte to
 *      preserve the canonical destination. The **fallback** `jobUrl`
 *      constructor (when Greenhouse omits `absolute_url` — a
 *      defence-in-depth path Greenhouse has not exercised against
 *      this tenant in the audit window) defaults to the canonical
 *      Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/epicgames/jobs/<id>` rather
 *      than reconstructing the vanity-domain shape, because the
 *      vanity-domain shape requires `epicgames.com`-side proxying
 *      that may not be guaranteed for all listing IDs (same fallback
 *      strategy as ClassPass — Spec 067 § 10 D-04).
 *
 * Shared with ClassPass:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Epic Games's `content`
 *     is HTML-entity-encoded (`&lt;div class=&quot;content-intro&quot;&gt;
 *     &lt;h2&gt;WHAT MAKES US EPIC?&lt;/h2&gt;...`), so the plugin
 *     decodes entities BEFORE stripping tags. **Twenty-fifth** plugin
 *     in the cohort to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted.** Wire `company_name === 'Epic Games'`
 *     byte-for-byte (the multi-token bare brand name with internal
 *     whitespace; no legal-entity suffix on the wire — distinct from
 *     the legal-entity name "Epic Games, Inc." that appears in
 *     current SEC filings and the prior "Epic MegaGames, Inc." legal
 *     name from before the 1999 rebrand); the plugin reads
 *     `listing.company_name` directly with `'Epic Games'` as a
 *     defensive fallback. **Nineteenth cohort plugin to omit D-09**,
 *     and the **second** cohort plugin to ship with a multi-token
 *     bare-brand wire `company_name` (after Scale AI `'Scale AI'`).
 *
 *   - **D-10 — wire-title `.trim()` applied.** At least 2 of 74 wire
 *     titles in the run-279 probe carry trailing ASCII-space padding
 *     (`'Partnerships Director - Sports & Talent '` — twice, on two
 *     distinct listing IDs targeting the Cary, North Carolina office).
 *     The plugin applies `.trim()` to the wire `title` before
 *     downstream filters and emit. **Eleventh cohort plugin to apply
 *     D-10** (after Brex, Buildkite, ZoomInfo, Attentive, Elastic,
 *     Intercom, Mixpanel, Faire, Carta, and ClassPass).
 *
 *   - **D-11 — fully-clean department pass-through.** Epic Games's
 *     wire department names are 0 of 74 padded (0 % pad rate). The
 *     plugin emits the wire `departments[0].name` byte-for-byte
 *     without a `.trim()` (the pass-through is a no-op on the clean
 *     wire data; if Epic Games adds padding upstream in the future,
 *     the pass-through observability lock catches the diff in the
 *     unit tests).
 */
const COMPANY_NAME = 'Epic Games';
const ID_PREFIX = 'epicgames-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'epicgames', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.EPICGAMES,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class EpicgamesService implements IScraper {
  private readonly logger = new Logger(EpicgamesService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Epic Games');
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
      this.logger.log(`Epic Games: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.EPICGAMES;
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

    this.logger.log(`Epic Games: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
