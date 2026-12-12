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
 * Attentive Mobile Inc. — AI-native conversational-commerce / SMS &
 * email-marketing platform vendor — publishes its consolidated careers
 * board through Greenhouse at the bare `attentive` slug (no asymmetry;
 * see Spec 058 § 10 D-05).
 *
 * One structural deviation from the Webflow (Spec 056) template:
 *
 *   1. **D-10 — wire-title `.trim()`.** A subset of Attentive wire
 *      titles carry trailing ASCII-space padding (4 of 59 titles in
 *      the run-268 probe — e.g. `'Director of Engineering, Intelligent
 *      Messaging '`, `'Principal Technical Program Manager '`,
 *      `'Staff Software Engineer, Streaming '`, `'Support Engineer
 *      (West) '`). The plugin applies `.trim()` to the wire `title`
 *      before the empty-title skip check AND before the `searchTerm`
 *      filter AND before the `JobPostDto` emit, so the emitted `title`
 *      is the trimmed form. Fourth plugin in the cohort to apply a
 *      wire-title trim (after Brex `Spec 047 § 10 D-10`, Buildkite
 *      `Spec 050 § 10 D-10`, and ZoomInfo `Spec 057 § 10 D-10`).
 *
 * Description-cleanup pipeline `stripHtmlTags(decodeHtmlEntities(content))`
 * is identical to Webflow's because Attentive's `content` is also HTML-
 * entity-encoded (`&lt;div class=&quot;content-intro&quot;&gt;...`) —
 * confirmed via run #268's HTTP probe of the live API where the first
 * job's `content` starts with `&lt;div class=&quot;content-intro&quot;
 * &gt;&lt;div&gt;Attentive® is the AI marketing platform for 1:1
 * personalization redefining the way brands and people connect.` (Spec
 * 058 § 10 D-08). The wire payload also includes the named entity
 * `&rsquo;` (decodes to `'` U+2019) and the numeric entity `&#39;`
 * (decodes to apostrophe). This is the **fourteenth** company-direct
 * plugin in the cohort to use the entity-decode-then-tag-strip
 * description pipeline.
 *
 * Fallback `jobUrl` shape (`job-boards.greenhouse.io/attentive/jobs/<id>`)
 * matches the wire `absolute_url` byte-for-byte — same as Vercel /
 * Affirm / Gusto / Mercury / Buildkite / Netlify / Postman / Webflow
 * (Spec 058 § 10 D-04). This is the ninth plugin in the cohort to use
 * variant 2 (the US-region permalink subdomain).
 *
 * Brand-name pin (`'Attentive'`) matches the wire `company_name`
 * byte-for-byte — same as Postman / Netlify / Mercury / Buildkite /
 * CircleCI / Ramp Network / Toast / Webflow (Spec 058 § 10 D-09).
 *
 * Department pass-through preserves Attentive's flat single-token
 * department names (`'Finance'`, `'Engineering'`, `'Sales'`, `'Customer
 * Success'`, `'Office of CSO'`, etc.) byte-for-byte (Spec 058 § 10
 * D-11) — distinct from ZoomInfo's numeric-code-prefix format and
 * Toast's colon-separated nested-path format.
 */
const COMPANY_NAME = 'Attentive';
const ID_PREFIX = 'attentive-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'attentive', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ATTENTIVE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class AttentiveService implements IScraper {
  private readonly logger = new Logger(AttentiveService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Attentive');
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
      this.logger.log(`Attentive: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ATTENTIVE;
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

    this.logger.log(`Attentive: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
