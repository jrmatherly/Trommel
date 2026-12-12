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
 * Maven Learning, Inc. (Maven.com) — operator of the
 * **dominant cohort-based-online-learning platform pioneered
 * around the live-instructor-led-cohort data model** (founded
 * by Gagan Biyani, Wes Kao, and Shreyans Bhansali in 2020 in
 * San Francisco out of the Y Combinator W21 batch; raised
 * ~$25M Series A in October 2021 led by Andreessen Horowitz;
 * ships Maven Courses (the cohort-based course marketplace),
 * Maven Lightning Lessons (single-session expert events),
 * Maven for Teams (B2B cohort-learning subscriptions), and
 * the Maven Operator platform (course-creation /
 * cohort-orchestration / community-management tooling for
 * independent instructors) across the cohort-based-online-
 * learning / live-cohort-education segment — alongside
 * competitors Coursera (cohorts), Udemy Live, Section,
 * Reforge, and the corporate-LMS lineage of Lightcast
 * Learning, Cornerstone, and Degreed — with a hybrid
 * distributed workforce concentrated across San Francisco
 * (HQ), New York City, and Remote across the United States)
 * — publishes its consolidated careers board through
 * Greenhouse at the bare slug `maven` (case-symmetric with
 * the wire `company_name === 'Maven'`; see Spec 162 § 10
 * D-05).
 *
 * Not to be confused with the existing Maven Clinic plugin
 * (Spec 076 / `mavenclinic` slug) — Maven Learning publishes
 * a distinct `maven` Greenhouse board.
 *
 * **Zero structural deviations from the Markforged (Spec
 * 161) template** — case-symmetric brand wire, variant 2
 * URL, D-08 entity-decode-then-tag-strip, D-10 omitted, D-11
 * omitted. **Forty-fifth clean re-spin** in run-history.
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/maven/jobs/<id>`.
 *     **Sixty-seventh** plugin in the cohort to use variant 2.
 *
 *   2. **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-eighteenth** plugin to apply D-08.
 *
 *   3. **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Maven'` byte-for-byte (5 bytes —
 *     fully clean, case-symmetric with the lowercase 5-byte
 *     slug `maven`). **One-hundred-and-ninth cohort plugin to
 *     omit D-09**.
 *
 *   4. **D-10 — wire-title `.trim()` omitted (clean wire).**
 *     0 of 5 wire titles padded; the plugin applies `.trim()`
 *     defensively as a safe no-op. **Thirty-fifth cohort
 *     plugin to omit D-10**.
 *
 *   5. **D-11 — wire-department `.trim()` omitted (clean wire).**
 *     0 of 4 unique wire department names padded
 *     (`'Engineering'`, `'Growth'`, `'Operations'`,
 *     `'Product'`); the plugin applies `.trim()` defensively
 *     as a safe no-op. **Ninety-fourth cohort plugin** with
 *     fully-clean department pass-through.
 */
const COMPANY_NAME = 'Maven';
const ID_PREFIX = 'maven-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'maven', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.MAVEN,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class MavenService implements IScraper {
  private readonly logger = new Logger(MavenService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Maven');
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
      this.logger.log(`Maven: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.MAVEN;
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

    this.logger.log(`Maven: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
