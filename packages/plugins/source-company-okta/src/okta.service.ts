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
 * Okta, Inc. — operator of the **dominant identity-and-access-
 * management platform pioneered around the cloud-IDaaS / SSO /
 * MFA / lifecycle-management data model** (founded by Todd
 * McKinnon and Frederic Kerrest in 2009 in San Francisco;
 * public on the NASDAQ since April 2017 IPO under ticker
 * `OKTA` at ~$6.7B initial valuation; ships the Okta Identity
 * Cloud (Workforce Identity, Customer Identity Cloud — Auth0
 * platform acquired March 2021 for $6.5B), Adaptive MFA,
 * Lifecycle Management, API Access Management, and Advanced
 * Server Access across the identity-and-access-management /
 * IDaaS / zero-trust segment — alongside competitors Microsoft
 * Entra ID, Ping Identity, OneLogin, ForgeRock, and AWS IAM
 * Identity Center — with a hybrid distributed workforce
 * concentrated across San Francisco (HQ), Bellevue, Toronto,
 * Krakow, Bangalore, London, and Remote across the United
 * States, Canada, the United Kingdom, Poland, India, the
 * European Union, and the Asia-Pacific region) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `okta` (case-symmetric with the wire `company_name ===
 * 'Okta'`; see Spec 115 § 10 D-05).
 *
 * **One structural deviation from the Fastly (Spec 113)
 * template** — D-04 wire-shape variant 31 (first cohort plugin
 * to use variant 31; **first cohort observation of HTTPS-scheme
 * `www.`-prefixed brand-domain `/company/careers/opportunity/<id>`
 * id-in-path + gh_jid query**). Variant 31 is the id-in-path +
 * gh_jid query sister to Fastly's variant 30 (query-only id).
 * All other axes share with Fastly: D-08 entity-decode-then-
 * tag-strip, D-09 omitted with case-symmetric bare-brand wire,
 * D-10 applied (Okta 54/358 padded ~15.1 % — eighth-largest
 * D-10 pad rate observed in cohort), D-11 omitted with **first-
 * cohort suffix-numeric-ID dept naming sub-axis** (`<name>-<numeric ID>`).
 *
 *   1. **D-04 — wire-shape variant 31 (HTTPS-scheme `www.`-
 *      prefixed brand-domain `/company/careers/opportunity/<id>`
 *      id-in-path + gh_jid query — first cohort observation).**
 *      Okta publishes its `absolute_url` on a **previously-
 *      unobserved** shape
 *      `https://www.okta.com/company/careers/opportunity/<id>?gh_jid=<id>`
 *      with four sub-axes:
 *      a) **HTTPS scheme.**
 *      b) **`www.`-prefixed brand-domain** — same `www.` prefix
 *         as variants 16, 19, 20, 22, 30.
 *      c) **`/company/careers/opportunity/<id>` path** — first
 *         cohort observation of `/company/` prefix-segment AND
 *         singular `opportunity/<id>` leaf form (ClassPass uses
 *         plural `careers/opportunities/<id>`).
 *      d) **id-in-path + gh_jid query (dual-id form)** — Fastly
 *         variant 30 has query-only id; Okta variant 31 has
 *         id-in-path AND gh_jid query.
 *      **First** plugin in the cohort to use **wire-shape variant
 *      31** — the **thirty-fourth distinct wire-shape variant**
 *      in the company-direct cohort.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte;
 *      the **fallback** `jobUrl` constructor defaults to the
 *      canonical Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/okta/jobs/<id>`.
 *
 * Shared with Fastly:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Seventy-first** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Okta'` byte-for-byte (4 bytes —
 *     fully clean, case-symmetric with the lowercase 4-byte
 *     slug `okta`). **Sixty-second cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     54 of 358 wire titles in the run-325 probe carry trailing
 *     ASCII-space padding (~15.1 % pad rate; e.g. `'AI Operations
 *     Lead '`, `'Area Sales Director, Enterprise '`,
 *     `'Communications Data and Insights Manager '`, plus 51
 *     others). All trailing-only. **Thirty-ninth cohort plugin
 *     to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through with FIRST-
 *     COHORT suffix-numeric-ID dept naming sub-axis.** 0 of 358
 *     wire department names padded across 76 unique departments
 *     — but most follow a `<name>-<numeric ID>` suffix
 *     convention (`'Accounting Operations-121'`, `'Auth0
 *     DevRel-494'`, `'BT Engineering Services-779'`, plus 73
 *     others). **Second cohort observation of numeric IDs in
 *     department names** after Constant Contact's prefix
 *     convention (Spec 111 — `'100 Engineering'`, etc.); Okta
 *     is the **first** cohort observation of the **suffix**
 *     form. Standard pass-through preserves the suffix bytes
 *     byte-for-byte. **Fifty-sixth cohort plugin** with fully-
 *     clean department pass-through.
 */
const COMPANY_NAME = 'Okta';
const ID_PREFIX = 'okta-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'okta', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.OKTA,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class OktaService implements IScraper {
  private readonly logger = new Logger(OktaService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Okta');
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
      this.logger.log(`Okta: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.OKTA;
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

    this.logger.log(`Okta: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
