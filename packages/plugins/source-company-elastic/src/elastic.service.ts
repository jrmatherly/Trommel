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
 * Elastic NV — search / observability / security analytics platform
 * vendor (developer of the Elastic Stack: Elasticsearch, Kibana,
 * Logstash, Beats; NYSE-listed under ticker ESTC) — publishes its
 * consolidated careers board through Greenhouse at the bare `elastic`
 * slug (no asymmetry; see Spec 060 § 10 D-05).
 *
 * One structural deviation from the Attentive (Spec 058) template:
 *
 *   1. **D-04 — wire-shape variant 11 fallback URL.** Elastic's tenant
 *      publishes its `absolute_url` on a **vanity-domain** shape
 *      `https://jobs.elastic.co/jobs?gh_jid=<id>&gh_jid=<id>` — the
 *      custom `jobs.elastic.co` host hosting the rendered Greenhouse
 *      iframe; the `gh_jid=<id>&gh_jid=<id>` duplicate query parameter
 *      is the wire form Greenhouse emits for vanity-domain tenants —
 *      the second `gh_jid` reflects the same listing id as the first,
 *      repeated literally on the wire. First plugin in the cohort to
 *      use variant 11 (distinct from variant 1's `boards.greenhouse.io
 *      /<slug>` apex shape, variant 2's modern US-region permalink
 *      subdomain `job-boards.greenhouse.io/<slug>/jobs/<id>`, and
 *      variant 10's legacy hosted-board apex `boards.greenhouse.io/
 *      <slug>/jobs/<id>?gh_jid=<id>` shape).
 *
 * Description-cleanup pipeline `stripHtmlTags(decodeHtmlEntities(content))`
 * is identical to Attentive's because Elastic's `content` is also HTML-
 * entity-encoded (`&lt;div class=&quot;content-intro&quot;&gt;&lt;p&gt;
 * Elastic, the Search AI Company...`) — confirmed via run #270's HTTP
 * probe of the live API where 193 of 193 wire jobs carry HTML entities
 * and 0 of 193 carry raw HTML tags (Spec 060 § 10 D-08). This is the
 * **sixteenth** company-direct plugin in the cohort to use the
 * entity-decode-then-tag-strip description pipeline.
 *
 * Wire `company_name` is `'Elastic'` byte-for-byte (no legal-entity
 * suffix on the wire — confirmed via run-270 probe where 193 of 193
 * wire jobs carry `company_name === 'Elastic'`); the plugin reads
 * `listing.company_name` directly without a string-literal pin (D-09
 * omitted).
 *
 * Wire `title` IS trimmed via `.trim()` because 16 of 193 wire titles
 * in the run-270 probe carry trailing ASCII-space padding — `'Account
 * Executive '`, `'Consulting Architect, Public Sector - Netherlands '`,
 * `'Customer Architect - EMEA Central '`, `'Enterprise Account
 * Executive '`, etc. (8.3 % of the open roles). Fifth plugin in the
 * cohort to apply D-10 (after Brex `Spec 047 § 10 D-10`, Buildkite
 * `Spec 050 § 10 D-10`, ZoomInfo `Spec 057 § 10 D-10`, and Attentive
 * `Spec 058 § 10 D-10`).
 *
 * Department pass-through preserves Elastic's compound `' - '`-
 * separated department names that scope region within line-of-business
 * (`'Sales - EMEA - UKI'`, `'Sales - APJ - India'`, `'Customer
 * Architects - EMEA'`, `'Consulting - EMEA'`, `'SA - Global'`,
 * `'Strategic Sourcing'`, etc.) byte-for-byte (Spec 060 § 10 D-11).
 */
const COMPANY_NAME = 'Elastic';
const ID_PREFIX = 'elastic-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'elastic', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.ELASTIC,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ElasticService implements IScraper {
  private readonly logger = new Logger(ElasticService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Elastic');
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
      this.logger.log(`Elastic: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.ELASTIC;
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

    this.logger.log(`Elastic: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
