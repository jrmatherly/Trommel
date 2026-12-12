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
 * Monzo Bank Ltd. — operator of the **dominant UK challenger-
 * bank platform pioneered around the mobile-first / app-only
 * personal-current-account data model** (founded by Tom
 * Blomfield, Jonas Huckestein, Jason Bates, Paul Rippon, and
 * Gary Dolman in February 2015 in London (originally as Mondo;
 * rebranded to Monzo in August 2016 after a trademark dispute);
 * authorised as a UK bank by the PRA in April 2017; raised
 * ~£1.1B across rounds at peak ~£4.5B / $5.9B valuation in
 * March 2024 led by CapitalG / Alphabet, GIC, and HongShan
 * (formerly Sequoia China); operates a US-domestic Monzo Inc.
 * subsidiary launched in 2022; ships current accounts, joint
 * accounts, business banking, savings pots, lending products,
 * and the Monzo Plus / Monzo Premium subscription tiers across
 * the UK challenger-bank segment — alongside competitors
 * Starling Bank, Revolut, Chase UK / JPMorgan, and N26 — with
 * a hybrid distributed workforce concentrated across London
 * (HQ), Cardiff, Barcelona, Dublin, Las Vegas, and Remote
 * across the United Kingdom, the European Union, and the
 * United States) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `monzo` (the lowercase
 * brand-name; case-symmetric with the wire `company_name ===
 * 'Monzo'` — see Spec 099 § 10 D-05).
 *
 * **Zero structural deviations from the Adyen (Spec 090)
 * template** — making this the **twelfth** Greenhouse-only
 * company-direct plugin in run-history to ship as a clean re-
 * spin (after Coursera, Flexport, Glossier, Marqeta, New Relic,
 * Scopely, Adyen, Bobbie, Cerebral, Misfits Market, plus a
 * corrected count). All five primary axes share with Adyen:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse
 *     host).** `https://job-boards.greenhouse.io/monzo/jobs/<id>`.
 *     **Twenty-seventh** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Fifty-fifth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Monzo'` byte-for-byte (5 bytes — fully
 *     clean; 0 of 65 padded). Case-symmetric with the lowercase
 *     5-byte slug `monzo`. **Forty-eighth cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     6 of 65 wire titles in the run-309 probe carry trailing
 *     ASCII-space padding (~9.2 % pad rate — close to Adyen's
 *     ~10 %, Faire's ~9.7 %). **Twenty-fifth cohort plugin to
 *     apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 65
 *     wire department names padded (`'Engineering'`, `'Data'`,
 *     `'Design'`, `'Finance'`, `'Legal'`, `'Marketing &
 *     Community'`, `'Information Security'`, `'Borrowing'`,
 *     `'Company Operations'`, `'Customer Operations'` — clean
 *     multi-token forms with internal whitespace and ampersands).
 *     **Forty-first cohort plugin** with fully-clean department
 *     pass-through.
 */
const COMPANY_NAME = 'Monzo';
const ID_PREFIX = 'monzo-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'monzo', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.MONZO,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class MonzoService implements IScraper {
  private readonly logger = new Logger(MonzoService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Monzo');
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
      this.logger.log(`Monzo: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.MONZO;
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

    this.logger.log(`Monzo: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
