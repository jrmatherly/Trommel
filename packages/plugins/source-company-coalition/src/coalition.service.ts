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
 * Coalition, Inc. — operator of the **dominant Active Cyber
 * Insurance platform pioneered around the cyber-risk-monitoring +
 * insurance-underwriting + incident-response data model**
 * (founded by Joshua Motta and John Hering in 2017 in San
 * Francisco; raised ~$755M across rounds at peak ~$5B valuation
 * in July 2022 led by Allianz X / Valor Equity Partners; ships
 * the Coalition Risk Management Platform alongside cyber + tech-
 * E&O insurance underwriting and the in-house Coalition Incident
 * Response (CIR) practice across the cyber-insurance / cyber-
 * security segment — alongside competitors At-Bay, Resilience,
 * Corvus Insurance (acquired by Travelers 2024), Cowbell, and
 * Beazley — with a hybrid distributed workforce concentrated
 * across San Francisco (HQ), New York, Toronto, London, and
 * Remote across the United States, Canada, the UK, and the EU)
 * — publishes its consolidated careers board through Greenhouse
 * at the bare slug `coalition` (the lowercase brand-stem; **slug-
 * vs-wire-vs-domain TRI-AXIS divergence** — see Spec 095 § 10
 * D-05: slug `coalition` (9 bytes, lowercase, brand-stem only)
 * vs wire `'Coalition, Inc.'` (15 bytes, includes legal-entity
 * suffix `, Inc.`) vs domain `coalitioninc.com` (16 bytes, slug-
 * divergent vanity with concatenated TLD-stem like billcom)).
 *
 * **Three structural deviations from the BILL (Spec 092)
 * template** — D-04 wire-shape variant 25 (NEW — first cohort
 * plugin to use variant 25; www-prefixed slug-divergent vanity
 * domain `coalitioninc.com` + root-level `/job-posting` +
 * single `gh_jid` query); D-09 omitted with **legal-entity
 * comma-suffix wire form** (first cohort observation of
 * `'<Brand>, Inc.'` legal-name wire — distinct from prior
 * 42 cohort plugins which all carried bare-brand wire forms);
 * D-10 applied with **leading-double-space pad sub-axis** (1 of
 * 19 wire titles `'  Senior Incident Response Analyst'` —
 * first cohort observation of leading-multi-byte-ASCII-space
 * pad-byte run; Scopely's run-297 multi-byte trailing was the
 * trailing equivalent).
 *
 *   1. **D-04 — wire-shape variant 25 (www-prefixed slug-
 *      divergent vanity `/job-posting` single-id query —
 *      first cohort observation).** Coalition publishes
 *      `absolute_url` on
 *      `https://www.coalitioninc.com/job-posting?gh_jid=<id>`
 *      with three distinguishing sub-axes:
 *      a) **`www.`-prefixed brand-domain `www.coalitioninc.com`**
 *         — same prefix sub-axis as variants 16/19/20/24;
 *         distinct from variants 13/15/18/23 which use the
 *         bare brand-domain.
 *      b) **Slug-divergent vanity** — slug `coalition` is the
 *         9-byte lowercase brand-stem, but the customer-facing
 *         domain `coalitioninc.com` concatenates the legal-
 *         entity suffix `inc` AND the TLD-stem `.com`. Same
 *         slug-vs-domain TLD-stem elision/re-insertion sub-axis
 *         as variant 24 (BILL — slug `billcom` vs domain
 *         `bill.com`). **Second** cohort observation of slug-
 *         divergent vanity domain.
 *      c) **Root-level `/job-posting` (singular hyphenated)
 *         single-id query `?gh_jid=<id>`** — same path-segment
 *         shape as variant 23 (Benevity's `/job-posting`); same
 *         single-id query as variants 13/15/18/19/20/23.
 *         Distinct from variant 24's bare `/job` + dual-id query.
 *      **First** plugin in the cohort to use **wire-shape
 *      variant 25** — the **twenty-eighth distinct wire-shape
 *      variant**.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte.
 *      The **fallback** `jobUrl` constructor defaults to the
 *      canonical Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/coalition/jobs/<id>`.
 *
 *   2. **D-09 — brand-name trim omitted with FIRST-COHORT
 *      legal-entity comma-suffix wire form `'Coalition, Inc.'`.**
 *      Wire `company_name === 'Coalition, Inc.'` byte-for-byte
 *      (15 bytes — fully clean; 0 of 19 padded). The wire
 *      includes the **comma-space-`Inc.`** legal-entity suffix
 *      — the **first cohort observation** of a wire
 *      `company_name` that carries an embedded legal-entity
 *      suffix. All prior 42 cohort plugins carried bare-brand
 *      wire forms (e.g. `'Cerebral'`, `'Bobbie'`, `'Adyen'`,
 *      `'BILL'`, `'Coursera'`) and noted in their per-plugin
 *      docstrings that the legal-entity name was distinct from
 *      the wire (e.g. `"Cerebral, Inc."`, `"Bobbie, Inc."`).
 *      Coalition reverses this convention: the wire IS the
 *      legal name. The plugin emits the wire byte-for-byte
 *      (preserving `'Coalition, Inc.'`) with a defensive
 *      `'Coalition, Inc.'` fallback. Downstream cross-source
 *      dedup (if used) is responsible for canonicalising the
 *      legal-entity-vs-bare-brand axis. **Forty-fourth cohort
 *      plugin to omit D-09**, **first** with embedded legal-
 *      entity suffix.
 *
 *   3. **D-10 — wire-title `.trim()` applied (leading-double-
 *      space form — first cohort observation of leading-multi-
 *      byte-ASCII-space pad-byte run).** 1 of 19 wire titles in
 *      the run-305 probe carries a **leading-double-ASCII-space**
 *      pad (`'  Senior Incident Response Analyst'` — 2 leading
 *      ASCII spaces; ~5.3 % pad rate). All prior leading-pad
 *      D-10 observations (DataCamp, New Relic, Scopely's dual-
 *      pad cases) were single-leading-space; Scopely's run-297
 *      multi-byte trailing observation surfaced the trailing
 *      equivalent. Coalition is the **first** cohort plugin to
 *      observe a **leading-multi-byte-ASCII-space pad-byte run**
 *      under D-10. Standard `String.prototype.trim()` strips
 *      arbitrary-length leading/trailing whitespace runs in a
 *      single call — no implementation change vs peers. **Twenty-
 *      second cohort plugin to apply D-10**.
 *
 * Shared with BILL:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Fifty-first** plugin to apply D-08.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 19
 *     wire department names padded (`'Claims'`, `'Customer
 *     Success'`, `'Data'`, `'Engineering'`, `'Incident Response
 *     (CIR)'`, `'Legal'`, `'Security Engineering'`, `'Security
 *     Sales'` — clean multi-token forms with parenthesised
 *     initialism). **Thirty-ninth cohort plugin** with fully-
 *     clean department pass-through.
 */
const COMPANY_NAME = 'Coalition';
const ID_PREFIX = 'coalition-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'coalition', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.COALITION,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class CoalitionService implements IScraper {
  private readonly logger = new Logger(CoalitionService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Coalition');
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
      this.logger.log(`Coalition: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.COALITION;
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

    this.logger.log(`Coalition: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
