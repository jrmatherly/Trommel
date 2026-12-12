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
 * Cameo, Inc. — celebrity-personalised-video marketplace vendor
 * (operator of Cameo Marketplace, Cameo for Business, Cameo Calls,
 * Cameo Kids, Cameo Direct, and Cameo Pass) — publishes its
 * consolidated careers board through Greenhouse at the bare slug
 * `cameo` (the lowercase brand name; no whitespace transform required
 * since the brand is a single word; see Spec 065 § 10 D-05). The wire
 * `company_name` is the single-token bare brand `'Cameo'` byte-for-
 * byte.
 *
 * One structural deviation from the Scale AI (Spec 064) template:
 *
 *   1. **D-11 partial-pad department pass-through.** Scale AI's wire
 *      department names are all trim-clean. Cameo carries 1 of 3 wire
 *      department names with a trailing ASCII-space pad byte
 *      (`'Cameo for Business '` — the second-listing department; the
 *      other two are clean). The plugin emits the wire
 *      `departments[0].name` byte-for-byte (no department-name trim —
 *      the pass-through preserves byte-fidelity to the wire shape).
 *      First cohort plugin to ship a wire department-name with
 *      trailing ASCII-space padding pass-through observability.
 *
 * Shared with Scale AI:
 *
 *   - **D-04 — wire-shape variant 2.** Cameo's tenant publishes its
 *     `absolute_url` on the modern US-region permalink subdomain
 *     `https://job-boards.greenhouse.io/cameo/jobs/<id>` shape — the
 *     **thirteenth** plugin in the cohort to use variant 2 (after
 *     Vercel, Affirm, Gusto, Mercury, Buildkite, Netlify, Postman,
 *     Webflow, Attentive, Intercom, Mixpanel, and Scale AI). The
 *     fallback `jobUrl` constructor mirrors this byte-for-byte.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Cameo's `content` is
 *     HTML-entity-encoded (`&lt;p&gt;At Cameo, we make impossible
 *     connections possible...`), so the plugin decodes entities
 *     BEFORE stripping tags. **Twenty-first** plugin in the cohort
 *     to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted.** Wire `company_name === 'Cameo'`
 *     byte-for-byte (the single-token bare brand name; no legal-
 *     entity suffix); the plugin reads `listing.company_name`
 *     directly with `'Cameo'` as a defensive fallback. **Fifteenth
 *     cohort plugin to omit D-09**, returning to the single-word
 *     bare-brand wire form (Mixpanel `'Mixpanel'`, Faire `'Faire'`,
 *     Intercom `'Intercom'`, Elastic `'Elastic'`, Webflow
 *     `'Webflow'`, Attentive `'Attentive'`, Postman `'Postman'`,
 *     Netlify `'Netlify'`, Mercury `'Mercury'`, Buildkite
 *     `'Buildkite'`, CircleCI `'CircleCI'`, Toast `'Toast'`, plus the
 *     Ramp Network slug-collapse case where the wire `company_name
 *     === 'Ramp'` was single-word despite the slug being
 *     `rampnetwork`) — distinct from Scale AI's first-of-its-kind
 *     multi-token bare-brand wire `company_name === 'Scale AI'`.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 3 wire titles in
 *     the run-275 probe carry trailing ASCII-space padding
 *     (`'Automation Engineer'`, `'Business Development Representative
 *     - Cameo for Business'`, `'Summer Internship (2026)- Talent/
 *     Creator Acquisition'`). The plugin emits `listing.title` byte-
 *     for-byte without a `.trim()`. Structurally analogous to Chime
 *     (Spec 059 § 10 D-10) and Scale AI (Spec 064 § 10 D-10) — both
 *     also omitted, distinct from the trim-applied cohort: Brex,
 *     Buildkite, ZoomInfo, Attentive, Elastic, Intercom, Mixpanel,
 *     and Faire.
 */
const COMPANY_NAME = 'Cameo';
const ID_PREFIX = 'cameo-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'cameo', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CAMEO,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class CameoService implements IScraper {
  private readonly logger = new Logger(CameoService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Cameo');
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
      this.logger.log(`Cameo: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CAMEO;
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

    this.logger.log(`Cameo: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
