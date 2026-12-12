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
 * Sezzle, Inc. (Sezzle.com) — operator of the **Buy-Now-Pay-
 * Later (BNPL) short-term-instalment payments platform
 * pioneered around the four-instalment-over-six-weeks
 * consumer-credit data model** (founded by Charlie Youakim,
 * Paul Paradis, and Killian Brackey in 2016 in Minneapolis,
 * MN; listed publicly on Nasdaq under the ticker `SEZL`
 * after a secondary offering in August 2023; ships Sezzle
 * Pay-in-4 (short-term BNPL), Sezzle Anywhere (cardless
 * wallet), Sezzle Up (credit-builder), and Sezzle Premium
 * (subscription-bundled merchant access) across the BNPL /
 * deferred-payments / consumer-credit segment — alongside
 * competitors Affirm, Klarna, Afterpay, Zip, PayPal Pay-in-
 * 4, Apple Pay Later, and Splitit — with a hybrid
 * distributed workforce concentrated across Minneapolis
 * (HQ), Toronto, Sydney, Bangalore, Bogota, and Remote
 * across the United States, Canada, Australia, and Latin
 * America) — publishes its consolidated careers board
 * through Greenhouse at the bare slug `sezzle` (case-
 * symmetric with the wire `company_name === 'Sezzle'`; see
 * Spec 169 § 10 D-05).
 *
 * **One D-11 sub-axis deviation from the Instabase (Spec
 * 158) template** — Instabase observes a trailing-pad-only
 * D-11 form, whereas Sezzle observes a **mixed form** (3
 * both-end + 1 leading-only + 1 trailing-only of 11 unique
 * departments) with three NEW first-cohort sub-observations
 * (D-11 both-end pad, D-11 leading-only pad, multi-character
 * 2-char leading whitespace pad). The wire-implementation
 * is byte-for-byte identical because `.trim()` is symmetric
 * over both ends and over multi-character whitespace runs.
 * **Forty-eighth near-clean re-spin** in run-history.
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/sezzle/jobs/<id>`.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *
 *   3. **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Sezzle'` byte-for-byte (6 bytes —
 *     fully clean, case-symmetric with the lowercase 6-byte
 *     slug `sezzle`).
 *
 *   4. **D-10 — wire-title `.trim()` APPLIED (mixed-pad form,
 *      tenth cohort leading-pad observation).** 38 of 181
 *      wire titles in the run-379 probe carry whitespace
 *      padding — 6 leading-only + 32 trailing-only. The
 *      plugin applies `.trim()` to the wire `title` byte-
 *      for-byte before downstream emit.
 *
 *   5. **D-11 — wire-department `.trim()` APPLIED (NEW MIXED
 *      form + three first-cohort sub-observations).** 5 of
 *      11 unique wire department names padded — 3 both-end
 *      pad with 2-character leading whitespace
 *      (`'  CS-Customer Support '`, `'  EX-Executive '`,
 *      `'  PR-Product '`), 1 leading-only pad with 2-character
 *      leading whitespace (`'  PO-People Ops'`), 1 trailing-
 *      only pad (`'STR-Corporate Development '`). The plugin
 *      applies `.trim()` to the wire `departments[0].name`
 *      byte-for-byte before downstream emit. `.trim()` is
 *      symmetric over both ends and over multi-character
 *      whitespace runs.
 */
const COMPANY_NAME = 'Sezzle';
const ID_PREFIX = 'sezzle-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'sezzle', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.SEZZLE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class SezzleService implements IScraper {
  private readonly logger = new Logger(SezzleService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Sezzle');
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
      this.logger.log(`Sezzle: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.SEZZLE;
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

    this.logger.log(`Sezzle: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
