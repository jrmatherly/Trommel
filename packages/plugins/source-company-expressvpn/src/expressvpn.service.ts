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
 * Express Technologies Ltd. (operating as ExpressVPN) —
 * operator of the **dominant consumer-VPN provider pioneered
 * around the TrustedServer RAM-only no-disk-write architecture**
 * (founded by Peter Burchhardt and Dan Pomerantz in 2009 in
 * the British Virgin Islands; acquired by Kape Technologies
 * in September 2021 for $936M; ships ExpressVPN VPN client
 * (Lightway protocol), Aircove (Wi-Fi router with VPN built-
 * in), and password-manager + identity-defender features
 * across the consumer-privacy / VPN-SaaS / consumer-
 * cybersecurity vertical — alongside competitors NordVPN,
 * Surfshark, ProtonVPN, and Mullvad — with a hybrid
 * distributed workforce concentrated across British Virgin
 * Islands (HQ), London, Hong Kong, Tortola, and Remote across
 * the United States, Europe, and APAC) — publishes its
 * consolidated careers board through Greenhouse at the bare
 * slug `expressvpn` (case-asymmetric with the wire
 * `company_name === 'ExpressVPN'` PascalCase concat — same
 * byte-count (10 bytes) but byte-distinct via case at FOUR
 * indices: 0 (`E` vs `e`), 7 (`V` vs `v`), 8 (`P` vs `p`),
 * and 9 (`N` vs `n`); caps at byte 7-8-9 form the embedded
 * 3-letter acronym `VPN` at the tail. See Spec 145 § 10
 * D-09).
 *
 * **One structural deviation from the PagerDuty (Spec 117)
 * template** — D-09 sub-axis (PagerDuty TWO-cap PascalCase
 * caps 0/5 → ExpressVPN FIRST-COHORT FOUR-cap PascalCase
 * caps 0/7/8/9 forming embedded 3-letter acronym `VPN`).
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/expressvpn/jobs/<id>`.
 *     **Fifty-fifth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-first** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with FIRST-COHORT
 *     FOUR-cap PascalCase case-asymmetric wire form.** Wire
 *     `company_name === 'ExpressVPN'` byte-for-byte (10 bytes
 *     — fully clean; 0 of 29 padded). Slug `expressvpn` is
 *     10 bytes lowercase; case-asymmetric at FOUR byte
 *     indices: 0 (`E` vs `e`), 7 (`V` vs `v`), 8 (`P` vs
 *     `p`), 9 (`N` vs `n`). Caps at 7-8-9 form the embedded
 *     3-letter acronym `VPN` at the tail. **First cohort
 *     observation of FOUR-cap PascalCase D-09 sub-axis** —
 *     distinct from prior TWO-cap forms (SoFi caps 0/2,
 *     StockX caps 0/5, xAI caps 0/2 lowercase first,
 *     LaunchDarkly caps 0/6, PagerDuty caps 0/5,
 *     ComplyAdvantage caps 0/6) and prior THREE-cap forms
 *     (AssemblyAI caps 0/8/9 forming `AI`, BigID caps 0/3/4
 *     forming `ID`). ExpressVPN's caps form a 3-letter
 *     acronym `VPN` rather than 2-letter. **Ninth PascalCase
 *     case-asymmetric plugin overall** in the cohort.
 *     **Ninety-second cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     3 of 29 wire titles in the run-355 probe carry trailing
 *     padding (~10.3 % pad rate, all trailing-only) — 2
 *     ASCII-space pads (`'Senior UX Designer '`, `'UX Growth
 *     Designer '`) + **1 mojibake-NBSP pad** (`'Customer
 *     Success Data Lead Â '` carries `c3 82 c2 a0` byte
 *     sequence — wire-side double-UTF-8-encoded U+00A0 NBSP).
 *     **Second cohort observation of mojibake-NBSP pad form**
 *     after Bloomreach (Spec 139, run #349). JavaScript
 *     `.trim()` includes U+00A0 NBSP in its `WhiteSpace` set
 *     so the trailing NBSP is stripped; the residual mojibake
 *     `Â` (U+00C2) byte remains by-design — wire-faithful.
 *     **Sixty-second cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 29
 *     wire department names padded across 7 unique departments
 *     (`'Business Operations'`, `'Data Engineering & Insights'`,
 *     `'Design'`, `'Engineering'`, `'Marketing'`, `'Product
 *     Marketing'`, `'Security'` — clean multi-token forms
 *     with internal whitespace and ampersands). Pass-through
 *     preserves byte-for-byte. **Eighty-first cohort plugin**
 *     with fully-clean department pass-through.
 */
const COMPANY_NAME = 'ExpressVPN';
const ID_PREFIX = 'expressvpn-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'expressvpn', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.EXPRESSVPN,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ExpressvpnService implements IScraper {
  private readonly logger = new Logger(ExpressvpnService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape ExpressVPN');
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
      this.logger.log(`ExpressVPN: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.EXPRESSVPN;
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

    this.logger.log(`ExpressVPN: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
