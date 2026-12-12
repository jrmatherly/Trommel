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
 * N26 GmbH — operator of the **dominant pan-European challenger-
 * bank platform pioneered around the mobile-first / app-only
 * personal-current-account data model on a German-banking-
 * licence base** (founded by Valentin Stalf and Maximilian
 * Tayenthal in February 2013 in Berlin (originally as Number26
 * referencing the Rubik's-cube 26-position metaphor; rebranded
 * to N26 in July 2016 after acquiring the BaFin / European
 * Central Bank full banking-licence in mid-2016); raised ~$1.7B
 * across rounds at peak ~$9B / €8B valuation in October 2021
 * led by Third Point Ventures and Coatue Management; ships
 * current accounts, joint accounts, savings accounts, and the
 * N26 Smart / N26 You / N26 Metal subscription tiers across
 * the EU challenger-bank segment — alongside competitors Monzo,
 * Revolut, Bunq, Wise, and bunq — with a hybrid distributed
 * workforce concentrated across Berlin (HQ), Barcelona, Vienna,
 * Paris, Milan, Madrid, and Remote across the European Union)
 * — publishes its consolidated careers board through Greenhouse
 * at the bare slug `n26` (the lowercase digit-suffixed brand-
 * stem; case-asymmetric ON THE LETTER ONLY with the wire
 * `company_name === 'N26'` 3-byte uppercase form — see Spec
 * 100 § 10 D-05).
 *
 * **Two structural deviations from the Epic Games (Spec 069)
 * template** — D-04 wire-shape variant 27 (NEW — first cohort
 * plugin to use variant 27; bare brand-domain `n26.com` +
 * locale-region single-segment prefix `/en-eu/` + `/careers/
 * positions/` path + path-id + query-id); D-09 omitted with
 * case-asymmetric all-caps-letter + digits short wire form
 * (vs Epic Games' multi-token internal-whitespace bare-brand
 * wire `'Epic Games'`).
 *
 *   1. **D-04 — wire-shape variant 27 (bare brand-domain
 *      locale-region-segment `/careers/positions/` path-id +
 *      query-id — first cohort observation).** N26 publishes
 *      `absolute_url` on
 *      `https://n26.com/en-eu/careers/positions/<id>?gh_jid=<id>`
 *      with four distinguishing sub-axes:
 *      a) **Bare brand-domain `n26.com`** — same as variants
 *         13 (Epic Games), 15 (Lattice), 18 (Bitwarden), 23
 *         (Benevity); distinct from variants 16/19/20/24/25
 *         (`www.`-prefixed) and variants 8/21/26 (careers-
 *         subdomain).
 *      b) **Locale-region single-segment prefix `/en-eu/`** —
 *         a SINGLE hyphenated path segment encoding a locale-
 *         and-region tag. **First cohort observation** of a
 *         hyphenated locale-region single-segment form;
 *         distinct from variant 21's single `/en/` (locale only)
 *         and variant 26's `/global/en/` (region-cluster +
 *         locale, two segments).
 *      c) **`/careers/positions/<id>` path-id form** — `/careers/`
 *         ancestor segment with `/positions/` parent and id-in-
 *         path. Same `/careers/`-prefix sub-axis as variants 13/
 *         18/19/20/22/23/25; first cohort observation of a
 *         `/positions/` parent segment (vs variants 13's
 *         `/jobs/`, 19's `/job/`, 20's `/job-post/`, 23's
 *         `/job-posting/`).
 *      d) **Path-id + query-id dual-id `?gh_jid=<id>`** — same
 *         dual-id form as variant 26 (HelloFresh) and variant
 *         13 (Epic Games); distinct from variant 24 (BILL's
 *         bare-id-and-query-id dual-id).
 *      **First** plugin in the cohort to use **wire-shape
 *      variant 27** — the **thirtieth distinct wire-shape
 *      variant**.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte.
 *      The **fallback** `jobUrl` constructor defaults to the
 *      canonical Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/n26/jobs/<id>`.
 *
 *   2. **D-09 — brand-name trim omitted with CASE-ASYMMETRIC
 *      ALL-CAPS-LETTER + DIGITS SHORT WIRE FORM.** Wire
 *      `company_name === 'N26'` byte-for-byte (3 bytes — fully
 *      clean; 0 of 47 padded). Slug `n26` is 3 bytes lowercase;
 *      case-asymmetric ON THE LETTER ONLY (`'N'` vs `'n'`) — the
 *      digits `26` are byte-identical between slug and wire.
 *      **First cohort observation** of a wire `company_name`
 *      that combines an uppercase letter with digits in a
 *      compact 3-byte form (BILL was the prior all-caps short
 *      wire form at 4 bytes but contained no digits). The
 *      plugin emits the wire byte-for-byte with a defensive
 *      `'N26'` fallback. **Forty-ninth cohort plugin to omit
 *      D-09**.
 *
 * Shared with Epic Games (Spec 069):
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Fifty-sixth** plugin to apply D-08.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     2 of 47 wire titles in the run-310 probe carry trailing
 *     ASCII-space padding (~4.3 % pad rate — close to Epic
 *     Games' ~2.7 % rate). **Twenty-sixth cohort plugin to
 *     apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 47
 *     wire department names padded (`'Banking Operations'`,
 *     `'Business'`, `'Executive Office'`, `'Finance'`,
 *     `'Group Internal Audit'`, `'Legal'`, `'Marketing'`,
 *     `'Operations'`, plus 12 others — clean multi-token
 *     forms). **Forty-second cohort plugin** with fully-clean
 *     department pass-through.
 */
const COMPANY_NAME = 'N26';
const ID_PREFIX = 'n26-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'n26', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.N26,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class N26Service implements IScraper {
  private readonly logger = new Logger(N26Service.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape N26');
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
      this.logger.log(`N26: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.N26;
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

    this.logger.log(`N26: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
