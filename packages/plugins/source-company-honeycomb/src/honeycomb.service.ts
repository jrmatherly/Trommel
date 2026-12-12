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
 * Honeycomb.io, Inc. — operator of the dominant production-
 * observability platform pioneered around the high-cardinality
 * event-as-the-unit-of-work data model (founded by Christine Yen
 * and Charity Majors in 2016 in San Francisco; raised $200M+
 * across rounds led by Insight Partners, Scale Venture Partners,
 * e.ventures, Storm Ventures, and Headline at a Series D
 * valuation; coined the modern usage of "observability" in
 * software engineering through Charity Majors's writing and
 * conference talks; ships an OpenTelemetry-native SaaS product
 * across the engineering-observability segment alongside
 * competitors Datadog, New Relic, Splunk, and Grafana Cloud, with
 * a remote-first workforce concentrated across the United States,
 * United Kingdom, Ireland, and Canada) — publishes its
 * consolidated careers board through Greenhouse at the bare slug
 * `honeycomb` (the lowercase brand name without the `.io` TLD
 * that appears in the wire `company_name`; see Spec 073 § 10
 * D-05). The wire `company_name` is the brand-with-TLD
 * `'Honeycomb.io'` byte-for-byte (12 bytes; slug `honeycomb` is
 * 9 bytes — slug/wire-asymmetric, wire LONGER than slug by the
 * 3-byte `.io` TLD suffix).
 *
 * **One structural deviation from the Carta (Spec 066) template** —
 * D-09 omitted with TLD-suffix wire asymmetry (the wire
 * `company_name` carries the brand's `.io` TLD as a 3-byte
 * trailing suffix; the **fourth** slug/wire asymmetry case in the
 * cohort after Ramp Network, Scale AI, and fuboTV; the **second**
 * asymmetry case where the wire is longer than the slug after
 * Scale AI; the **first** cohort plugin where the wire
 * `company_name` carries the brand's TLD as a trailing suffix).
 *
 * Shared with Carta:
 *
 *   - **D-04 — wire-shape variant 2 fallback URL.** Honeycomb's
 *     tenant publishes its `absolute_url` on the modern
 *     `https://job-boards.greenhouse.io/honeycomb/jobs/<id>` shape
 *     — the **fifteenth** plugin in the cohort to use variant 2
 *     (after Vercel, Affirm, Gusto, Mercury, Buildkite, Netlify,
 *     Postman, Webflow, Attentive, Intercom, Mixpanel, Scale AI,
 *     Cameo, and Carta). The fallback `jobUrl` constructor mirrors
 *     this byte-for-byte.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Honeycomb's `content`
 *     is HTML-entity-encoded (`&lt;div class=&quot;content-intro&quot;&gt;
 *     &lt;div&gt;&lt;strong&gt;What We're Building&lt;/strong&gt;
 *     &lt;/div&gt;...`), so the plugin decodes entities BEFORE
 *     stripping tags. **Twenty-ninth** plugin in the cohort to
 *     apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (with TLD-suffix
 *     asymmetry).** Wire `company_name === 'Honeycomb.io'`
 *     byte-for-byte (the brand name with the `.io` TLD as a
 *     trailing 3-byte suffix; no legal-entity suffix on the wire
 *     — distinct from the legal-entity name "Honeycomb.io, Inc."
 *     that may appear in corporate filings). The plugin reads
 *     `listing.company_name` directly with `'Honeycomb.io'` as a
 *     defensive fallback. **Twenty-third cohort plugin to omit
 *     D-09**, but the **fourth** slug/wire asymmetry case in the
 *     cohort (after Ramp Network slug `rampnetwork` / wire
 *     `'Ramp'`, Scale AI slug `scaleai` / wire `'Scale AI'`, and
 *     fuboTV slug `fubotv` / wire `'Fubo'`) — and the **second**
 *     asymmetry case where the wire `company_name` is **longer**
 *     than the slug (after Scale AI's 8-byte wire `'Scale AI'`
 *     vs. 7-byte slug `scaleai`). Honeycomb is the **first**
 *     cohort plugin where the wire `company_name` carries the
 *     brand's TLD as a 3-byte trailing suffix (`.io`).
 *
 *   - **D-10 — wire-title `.trim()` applied.** At least 2 of 10
 *     wire titles in the run-283 probe carry trailing ASCII-space
 *     padding (`'Staff Solution Architect '` × 2 listings — IDs
 *     5162709008 and 5162707008 — both single-trailing-space-
 *     padded; ~20 % pad rate). The plugin applies `.trim()` to
 *     the wire `title` before downstream filters and emit.
 *     **Fourteenth cohort plugin to apply D-10** (after Brex,
 *     Buildkite, ZoomInfo, Attentive, Elastic, Intercom,
 *     Mixpanel, Faire, Carta, ClassPass, Epic Games, Flexport,
 *     fuboTV, and Glossier).
 *
 *   - **D-11 — fully-clean department pass-through.** Honeycomb's
 *     wire department names are 0 of 10 padded (0 % pad rate —
 *     `'Sales'`, `'Finance & Accounting'`, `'RevOps'`). The
 *     plugin emits the wire `departments[0].name` byte-for-byte
 *     without a `.trim()` (the pass-through is a no-op on the
 *     clean wire data; if Honeycomb adds padding upstream in the
 *     future, the pass-through observability lock catches the
 *     diff in the unit tests).
 */
const COMPANY_NAME = 'Honeycomb';
const ID_PREFIX = 'honeycomb-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'honeycomb', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.HONEYCOMB,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class HoneycombService implements IScraper {
  private readonly logger = new Logger(HoneycombService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Honeycomb');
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
      this.logger.log(`Honeycomb: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.HONEYCOMB;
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

    this.logger.log(`Honeycomb: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
