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
 * aCommerce — operator of the **dominant Southeast-Asian
 * end-to-end e-commerce enablement and brand-fulfilment
 * platform** providing brand-strategy / channel-management,
 * store operations, performance marketing, creative content
 * production, demand-and-supply planning, regional
 * warehousing-and-fulfilment, last-mile distribution,
 * customer service, and data-analytics services for global
 * consumer brands and retailers expanding across Southeast-
 * Asia (founded in 2013 by Paul Srivorakul and Tom
 * Srivorakul in Bangkok, Thailand; privately-held SEA-
 * headquartered direct-to-consumer enablement operator;
 * serves consumer-packaged-goods brands, fashion-and-beauty
 * brands, electronics brands, and multinational retailers in
 * Thailand, Indonesia, Singapore, Malaysia, and the
 * Philippines; ships brand-operations playbooks, regional
 * warehousing infrastructure, last-mile fulfilment networks,
 * performance-marketing engines, creative content studios,
 * and proprietary brand-management technology across the
 * Southeast-Asia e-commerce enablement / brand-fulfilment
 * segment — alongside peers Synagie, Luxasia, GHL Systems,
 * and regional logistics operators — with a hybrid
 * distributed workforce concentrated across Bangkok (HQ),
 * Jakarta, Manila / Taguig, Singapore, and Kuala Lumpur) —
 * publishes its consolidated careers board through Greenhouse
 * at the bare slug `acommerce` (wire `company_name ===
 * 'aCommerce'` — see Spec 180 § 10 D-09).
 *
 * **One structural deviation from the ACOG (Spec 179)
 * template** —
 *
 *   - **D-09 sub-axis:** acronym-by-initials slug derivation
 *     from a multi-token PascalCase + lowercase-connector
 *     wire form (`'American College of Obstetricians and
 *     Gynecologists'` 51 bytes — 6 wire-tokens, 4 PascalCase
 *     + 2 lowercase-connector; slug `acog` formed by sampling
 *     first letter of each PascalCase wire-token with
 *     connector-skip) → **single-token camelCase ONE-cap-at-
 *     byte-1 wire form** (`'aCommerce'` 9 bytes — single
 *     wire-token; byte 0 `'a'` lowercase, byte 1 `'C'`
 *     UPPERCASE (sole cap), bytes 2-8 `'ommerce'` all
 *     lowercase; slug `acommerce` is byte-for-byte lowercase
 *     of wire). **First cohort observation of (a) single-
 *     token camelCase classical wire form (lowercase-prefix
 *     + single-cap + lowercase-tail) AND (b) cap-at-byte-1-
 *     only D-09 sub-pattern.**
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/acommerce/jobs/<id>`.
 *     **Seventy-ninth** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-thirty-sixth** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name omitted at runtime; wire form
 *      pass-through.** Wire `company_name === 'aCommerce'`
 *      byte-for-byte (9 bytes). Single wire-token; byte 0
 *      `'a'` lowercase, byte 1 `'C'` UPPERCASE (sole cap),
 *      bytes 2-8 `'ommerce'` all lowercase (bytes 2='o',
 *      3='m', 4='m', 5='e', 6='r', 7='c', 8='e'). Slug is
 *      9-byte lowercase `acommerce` — formed by lowercasing
 *      byte 1 (`'C'` → `'c'`) and leaving the other 8 bytes
 *      unchanged. **127th cohort plugin to omit D-09.**
 *      **First cohort observation of (a) single-token
 *      camelCase classical wire form (lowercase-prefix +
 *      single-cap + lowercase-tail) AND (b) cap-at-byte-1-
 *      only D-09 sub-pattern.**
 *
 *   4. **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     9 of 60 wire titles in the run-390 probe carry trailing
 *     ASCII-space padding (~15.0 % pad rate).
 *     **Eighty-third cohort plugin to apply D-10**.
 *
 *   5. **D-11 — omitted (clean pass-through).** 0 of 13
 *     unique wire department names padded; wire
 *     `departments[0].name` flows through byte-for-byte.
 *     **107th cohort plugin with fully-clean department
 *     pass-through.**
 */
const COMPANY_NAME = 'aCommerce';
const ID_PREFIX = 'acommerce-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'acommerce', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ACOMMERCE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AcommerceService implements IScraper {
  private readonly logger = new Logger(AcommerceService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape aCommerce');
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
      this.logger.log(`aCommerce: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ACOMMERCE;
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

    this.logger.log(`aCommerce: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
