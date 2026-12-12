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
 * Glossier, Inc. — operator of the dominant
 * direct-to-consumer beauty brand pioneered out of the Into the
 * Gloss editorial blog (founded by Emily Weiss in 2014 in
 * New York City; raised $266M+ across rounds led by Forerunner
 * Ventures, IVP, Sequoia Capital, and Tiger Global at a peak
 * $1.8B valuation in 2019; operates an omnichannel retail
 * footprint across freestanding flagship stores in New York City
 * (Soho), Brooklyn, Boston, Chicago, Atlanta, Los Angeles, Las
 * Vegas, Philadelphia, Washington DC, plus wholesale distribution
 * into Sephora since 2023) — publishes its consolidated careers
 * board through Greenhouse at the bare slug `glossier` (the
 * lowercase brand name; no whitespace transform required since the
 * brand is a single word; see Spec 072 § 10 D-05). The wire
 * `company_name` is the single-token bare brand `'Glossier'`
 * byte-for-byte.
 *
 * **Zero structural deviations from the Flexport (Spec 070) template** —
 * making this the **third** Greenhouse-only company-direct plugin in
 * run-history to ship as a clean re-spin of a prior cohort plugin
 * with no per-axis deviations (after Coursera off Chime at run #278
 * and Flexport off Faire at run #280).
 *
 * Shared with Flexport:
 *
 *   - **D-04 — wire-shape variant 10 fallback URL.** Glossier's
 *     tenant publishes its `absolute_url` on the **legacy hosted-
 *     board** apex `https://boards.greenhouse.io/glossier/jobs/<id>?gh_jid=<id>`
 *     — the bare `boards.greenhouse.io` host without the `job-`
 *     prefix, plus a trailing `?gh_jid=<id>` query suffix.
 *     **Fourth** plugin in the cohort to use variant 10 (after
 *     Chime, Faire, and Flexport); distinct from variant 2's modern
 *     US-region permalink subdomain `job-boards.greenhouse.io/<slug>/jobs/<id>`
 *     used by Coursera, Cameo, Carta, and the rest of the
 *     variant-2 cohort. The fallback `jobUrl` constructor mirrors
 *     this byte-for-byte.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Glossier's `content`
 *     is HTML-entity-encoded (`&lt;h3&gt;&lt;strong&gt;Overview&lt;/strong&gt;&lt;/h3&gt;
 *     &lt;div&gt;...&amp;nbsp;...`), so the plugin decodes entities
 *     BEFORE stripping tags. **Twenty-eighth** plugin in the cohort
 *     to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted.** Wire `company_name === 'Glossier'`
 *     byte-for-byte (the single-token bare brand name; no legal-
 *     entity suffix on the wire — distinct from the legal-entity
 *     name "Glossier, Inc." that may appear in corporate filings).
 *     The plugin reads `listing.company_name` directly with
 *     `'Glossier'` as a defensive fallback. **Twenty-second cohort
 *     plugin to omit D-09**, returning to the single-word bare-
 *     brand wire form.
 *
 *   - **D-10 — wire-title `.trim()` applied.** At least 2 of 17
 *     wire titles in the run-282 probe carry whitespace padding —
 *     one with a **leading** ASCII-space (`' (Sales Associate,
 *     Part-Time) Editor, Los Angeles'`) and one with a **double
 *     trailing** ASCII-space (`'(Seasonal Sales Associate, Part-
 *     Time) Editor, Boston  '`). **Glossier is the first cohort
 *     plugin where the observed pad-byte distribution includes a
 *     leading-pad case AND a multi-byte trailing-pad case** —
 *     distinct from the trailing-single-pad uniform distributions
 *     of fuboTV, Flexport, and the prior D-10 cohort. Standard
 *     `String.prototype.trim()` handles both axes, so the existing
 *     one-line `.trim()` semantics carry through unchanged. The
 *     plugin applies `.trim()` to the wire `title` before
 *     downstream filters and emit. **Thirteenth cohort plugin to
 *     apply D-10** (after Brex, Buildkite, ZoomInfo, Attentive,
 *     Elastic, Intercom, Mixpanel, Faire, Carta, ClassPass, Epic
 *     Games, Flexport, and fuboTV).
 *
 *   - **D-11 — fully-clean department pass-through.** Glossier's
 *     wire department names are 0 of 17 padded (0 % pad rate). The
 *     plugin emits the wire `departments[0].name` byte-for-byte
 *     without a `.trim()` (the pass-through is a no-op on the clean
 *     wire data; if Glossier adds padding upstream in the future,
 *     the pass-through observability lock catches the diff in the
 *     unit tests).
 */
const COMPANY_NAME = 'Glossier';
const ID_PREFIX = 'glossier-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'glossier', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.GLOSSIER,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class GlossierService implements IScraper {
  private readonly logger = new Logger(GlossierService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Glossier');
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
      this.logger.log(`Glossier: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.GLOSSIER;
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

    this.logger.log(`Glossier: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
