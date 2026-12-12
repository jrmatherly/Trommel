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
 * Scopely Inc. — operator of the dominant mobile-games publishing
 * platform pioneered around the live-operations-and-licensed-IP-
 * game-portfolio data model (founded by Walter Driver, Eytan Elbaz,
 * Eric Futoran, and Ankur Bulsara in 2011 in Culver City, CA;
 * acquired by Savvy Games Group / Public Investment Fund of Saudi
 * Arabia in April 2023 at a $4.9B valuation; ships Monopoly GO!,
 * Star Trek Fleet Command, MARVEL Strike Force, WWE Champions,
 * Stumble Guys, and Pokémon GO (via the September 2024 acquisition
 * of Niantic's games division for $3.5B which brought Pikmin Bloom
 * under the Scopely umbrella) across the mobile-games segment —
 * alongside competitors Zynga, Playtika, Activision Blizzard
 * (King), Supercell, and Niantic — with a hybrid distributed
 * workforce concentrated across Culver City, Barcelona, Madrid,
 * Mexico City, Tel Aviv, Bangalore, Seoul, Tokyo, and Remote across
 * the United States, Europe, the Middle East, and Asia-Pacific) —
 * publishes its consolidated careers board through Greenhouse at
 * the bare slug `scopely` (the lowercase concatenated single-word
 * brand; case-symmetric with the wire `company_name === 'Scopely'`;
 * see Spec 087 § 10 D-05). The wire `company_name` is the literal
 * single-token bare-brand string `'Scopely'` byte-for-byte (7
 * bytes; case-symmetric with the lowercase 7-byte slug). All 170
 * listings in the run-297 probe (including listings tagged under
 * `departments[0].name === 'Niantic'` and `'Playgami'` operating-
 * division banners) carry the wire `'Scopely'` form.
 *
 * **Zero structural deviations from the Marqeta (Spec 084)
 * template** — making this the **seventh** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-spin
 * of a prior cohort plugin with no per-axis deviations (after
 * Coursera off Chime at run #278, Flexport off Faire at run #280,
 * Glossier off Flexport at run #282, Marqeta off Calendly at run
 * #294, and New Relic off Maven Clinic at run #295).
 *
 * Shared with Marqeta:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/scopely/jobs/<id>`.
 *     **Twentieth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Scopely's `content`
 *     is HTML-entity-encoded (`&lt;p&gt;&lt;strong&gt;Scopely&lt;
 *     /strong&gt; is the &lt;strong&gt;mobile-games publishing
 *     platform&lt;/strong&gt; behind Monopoly GO!, Star Trek
 *     Fleet Command, and MARVEL Strike Force...`), so the plugin
 *     decodes entities BEFORE stripping tags. **Forty-third**
 *     plugin in the cohort to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Scopely'` byte-for-byte (the single-
 *     token bare brand name; case-symmetric with the lowercase
 *     slug `scopely`); no legal-entity suffix on the wire —
 *     distinct from the legal-entity name "Scopely Inc." that
 *     appears in current SEC filings. The plugin reads
 *     `listing.company_name` directly with `'Scopely'` as a
 *     defensive fallback. **Thirty-sixth cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied.** 17 of 170 wire
 *     titles in the run-297 probe carry pad bytes (~10.0 % pad
 *     rate). Pad-form distribution: 2 leading-only, 12 trailing-
 *     only, 2 dual (`' D2C Program Manager '`, `' Senior
 *     Performance Marketing Manager '` — **second cohort
 *     observation of dual-pad on the title axis** after New
 *     Relic's run-295 single dual-pad; Scopely lifts dual-pad
 *     from a one-off to a recurring observation), 1 multi-byte
 *     trailing (`'Senior Software Engineer - Pikmin Bloom   '` —
 *     3 trailing ASCII spaces; **first cohort observation of
 *     multi-byte trailing pad**), 1 NBSP-trailing (`'Senior
 *     Analytics Engineer '` — U+00A0 non-breaking space;
 *     **first cohort observation of NBSP pad byte**). Standard
 *     `String.prototype.trim()` strips all five sub-axes in a
 *     single call (leading-only, trailing-only, dual, multi-byte
 *     trailing, NBSP-trailing) — no implementation change vs
 *     Marqeta. **Twenty-third cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** Scopely's
 *     wire department names are 0 of 170 padded (0 % pad rate —
 *     `'Slate Development Group'`, `'MonopolyGo'`, `'Finance'`,
 *     `'People'`, `'Legal'`, `'Slate Portfolio'`, `'Publishing'`,
 *     `'Operations'`, `'Niantic'`, `'Live Games Portfolio'`,
 *     `'Corporate'`, `'Playgami'` — clean multi-token forms
 *     with internal whitespace; the `'Niantic'` and `'Playgami'`
 *     department names are operating-division banners reflecting
 *     the post-acquisition structure, not separate Greenhouse
 *     tenants — distinct from prior cohort plugins where
 *     department names were strictly role-domain names). The
 *     plugin emits the wire `departments[0].name` byte-for-byte
 *     without a `.trim()`. **Thirty-third cohort plugin** with
 *     fully-clean department pass-through.
 */
const COMPANY_NAME = 'Scopely';
const ID_PREFIX = 'scopely-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'scopely', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.SCOPELY,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ScopelyService implements IScraper {
  private readonly logger = new Logger(ScopelyService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Scopely');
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
      this.logger.log(`Scopely: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.SCOPELY;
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

    this.logger.log(`Scopely: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
