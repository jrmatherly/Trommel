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
 * Benevity Inc. — operator of the dominant corporate-purpose
 * SaaS platform pioneered around the workplace-giving-and-
 * volunteering data model (founded by Bryan de Lottinville in
 * 2008 in Calgary; majority-acquired by Hg Capital in December
 * 2020 at a $1.1B valuation; ships an integrated giving-and-
 * volunteering / grants-management / employee-resource-group /
 * DEI-tracking platform across the corporate-purpose segment —
 * alongside competitors YourCause / Bonterra, Submittable,
 * Goodera, and WeSpire — with a hybrid distributed workforce
 * concentrated across Calgary, Toronto, San Francisco, London,
 * and Remote across North America and Europe) — publishes its
 * consolidated careers board through Greenhouse at the bare slug
 * `benevity` (the lowercase brand name; case-symmetric with the
 * wire `company_name === 'Benevity'`; see Spec 091 § 10 D-05).
 *
 * **One structural deviation from the Lookout (Spec 083)
 * template** — D-04 wire-shape variant 23 (first cohort plugin
 * to use variant 23; bare brand-domain + root-level
 * `/job-posting`; distinct from Lookout's variant 20
 * `www.`-prefixed brand-domain + `/careers/job-post`).
 *
 *   1. **D-04 — wire-shape variant 23 (bare brand-domain
 *      `/job-posting` singular-hyphenated query-only-id —
 *      first cohort observation).** Benevity publishes its
 *      `absolute_url` on a previously-unobserved shape
 *      `https://benevity.com/job-posting?gh_jid=<id>` with
 *      three distinguishing sub-axes:
 *      a) **Bare brand-domain `benevity.com`** — same as
 *         variants 13 (Epic Games), 15 (Lattice), 18
 *         (Bitwarden); distinct from variants 16/19/20 which
 *         use `www.` prefix.
 *      b) **No `/careers/` prefix** — Benevity's `/job-posting`
 *         is the entire path segment with no ancestor
 *         `/careers/`. Same root-level positioning as variant
 *         15 (Lattice's `/job`); distinct from variants 13, 18,
 *         19, 20 which all carry `/careers/` as the path-
 *         prefix.
 *      c) **`/job-posting` singular hyphenated** — distinct
 *         from variant 15's bare `/job` (no hyphen, no suffix),
 *         variant 20's `/careers/job-post` (`/careers/` prefix +
 *         slightly-different hyphenated form), and variant
 *         19's `/careers/job` (`/careers/` prefix + bare `/job`).
 *      Single `gh_jid` query parameter. **First** plugin in the
 *      cohort to use **wire-shape variant 23** — the **twenty-
 *      sixth distinct wire-shape variant**.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte.
 *      The **fallback** `jobUrl` constructor defaults to the
 *      canonical Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/benevity/jobs/<id>`.
 *
 * Shared with Lookout:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Forty-seventh** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Benevity'` byte-for-byte (8 bytes —
 *     fully clean). **Fortieth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 25 wire
 *     titles in the run-301 probe carry whitespace padding.
 *     **Seventeenth cohort plugin to omit D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 25
 *     wire department names padded (`'Engineering'`, `'Sales'`,
 *     `'Growth Marketing'`, `'Technology Operations'`,
 *     `'Finance'` — clean multi-token forms). **Thirty-sixth
 *     cohort plugin** with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Benevity';
const ID_PREFIX = 'benevity-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'benevity', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BENEVITY,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BenevityService implements IScraper {
  private readonly logger = new Logger(BenevityService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Benevity');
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
      this.logger.log(`Benevity: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BENEVITY;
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

    this.logger.log(`Benevity: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
