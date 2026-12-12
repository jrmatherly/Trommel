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
 * Scale AI, Inc. — AI data-labelling and frontier-AI training-data
 * infrastructure vendor (operator of Scale Data Engine, Scale GenAI
 * Platform, Scale Donovan, Scale Spellbook, Scale Studio, Scale
 * Document AI, Scale Forge, and the Scale Public Sector business
 * unit) — publishes its consolidated careers board through Greenhouse
 * at the slug-form `scaleai` (the lowercase brand name with the `'AI'`
 * suffix collapsed to `'ai'` and the internal whitespace removed; see
 * Spec 064 § 10 D-05). The wire `company_name` preserves the multi-
 * token display form `'Scale AI'` (with internal ASCII space) byte-
 * for-byte.
 *
 * One structural deviation from the Mixpanel (Spec 062) template:
 *
 *   1. **D-10 omitted.** Mixpanel applied `.trim()` because 1 of 9
 *      wire titles (~11.1 %) carried trailing ASCII-space padding.
 *      Scale AI's wire titles are all trim-clean (0 of 11 in the
 *      run-274 probe — `'Account Executive, Saudi Arabia'`, `'AI
 *      Applications Ops Lead, GPS'`, `'AI Deployment Strategist
 *      Intern'`, `'AI Product Manager'`, `'AI Strategy Consultant,
 *      Frontier Tech'`, `'Analytics & Data Science Manager,
 *      Finance'`, `'[Annotations] Operations Associate'`,
 *      `'[Annotations] Operations Program Manager'`, `'Applied AI
 *      Engineer, Enterprise'`, `'Applied AI Engineer, Enterprise
 *      GenAI'`, `'Applied AI Engineer, Global Public Sector'`). The
 *      plugin emits `listing.title` byte-for-byte without a `.trim()`.
 *      Structurally analogous to Chime (Spec 059 § 10 D-10 — also
 *      omitted), distinct from the trim-applied cohort: Brex,
 *      Buildkite, ZoomInfo, Attentive, Elastic, Intercom, Mixpanel,
 *      and Faire.
 *
 * Shared with Mixpanel:
 *
 *   - **D-04 — wire-shape variant 2.** Scale AI's tenant publishes
 *     its `absolute_url` on the modern US-region permalink subdomain
 *     `https://job-boards.greenhouse.io/scaleai/jobs/<id>` shape —
 *     the **twelfth** plugin in the cohort to use variant 2 (after
 *     Vercel, Affirm, Gusto, Mercury, Buildkite, Netlify, Postman,
 *     Webflow, Attentive, Intercom, Mixpanel). The fallback `jobUrl`
 *     constructor mirrors this byte-for-byte.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Scale AI's `content`
 *     is HTML-entity-encoded (`&lt;p&gt;As an Account Executive,
 *     you&#39;ll be responsible for growing the Global Public
 *     Sector business unit...`), so the plugin decodes entities
 *     BEFORE stripping tags. **Twentieth** plugin in the cohort to
 *     apply D-08.
 *
 *   - **D-09 — brand-name trim omitted.** Wire `company_name === 'Scale AI'`
 *     byte-for-byte (the multi-token bare brand name with internal
 *     ASCII space; no legal-entity suffix); the plugin reads
 *     `listing.company_name` directly with `'Scale AI'` as a
 *     defensive fallback. **Fourteenth cohort plugin to omit D-09**,
 *     AND the **first to omit D-09 against a multi-token bare-brand
 *     wire `company_name`** (every prior D-09-omission plugin had a
 *     single-word bare-brand wire — Mixpanel `'Mixpanel'`, Faire
 *     `'Faire'`, Intercom `'Intercom'`, Elastic `'Elastic'`, Webflow
 *     `'Webflow'`, Attentive `'Attentive'`, Postman `'Postman'`,
 *     Netlify `'Netlify'`, Mercury `'Mercury'`, Buildkite
 *     `'Buildkite'`, CircleCI `'CircleCI'`, Toast `'Toast'`, plus the
 *     Ramp Network slug-collapse case where the wire `company_name
 *     === 'Ramp'` was single-word despite the slug being
 *     `rampnetwork`).
 *
 *   - **D-11 — multi-word descriptive department name pass-through.**
 *     Scale AI's wire `departments[0].name` payload uses multi-word
 *     descriptive department names with optional initialisms like
 *     `'GPS Sales'` (Global Public Sector Sales), `'Engineering'`,
 *     `'Product'`, `'Operations'`, `'Annotations'`, `'Public Sector'`
 *     — partly distinct from Mixpanel's strict flat single-token
 *     format and Faire's pure multi-word descriptive format in that
 *     the wire payload may carry internal whitespace combined with
 *     capitalised initialisms. The plugin emits the wire
 *     `departments[0].name` byte-for-byte.
 */
const COMPANY_NAME = 'Scale AI';
const ID_PREFIX = 'scaleai-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'scaleai', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.SCALEAI,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ScaleaiService implements IScraper {
  private readonly logger = new Logger(ScaleaiService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Scale AI');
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
      this.logger.log(`Scale AI: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.SCALEAI;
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

    this.logger.log(`Scale AI: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
