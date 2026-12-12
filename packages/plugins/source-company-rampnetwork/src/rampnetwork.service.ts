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
 * Ramp Swaps Ltd — Web3 fiat-to-crypto onramp toolkit vendor — publishes
 * its consolidated careers board through Greenhouse at the bare
 * `rampnetwork` slug (no asymmetry beyond the standard whitespace-collapse
 * Greenhouse applies to multi-word brand names; see Spec 052 § 10 D-05).
 *
 * One structural deviation from the Buildkite template, isolated to this
 * file:
 *
 *  - Fallback `jobUrl` mirrors the wire `absolute_url` shape
 *    `https://job-boards.eu.greenhouse.io/rampnetwork/jobs/<id>` byte-for-
 *    byte — the EU-region permalink subdomain `job-boards.eu.greenhouse.io`
 *    rather than the US-region `job-boards.greenhouse.io` Buildkite /
 *    Mercury / Gusto / Affirm / Vercel use. This is the sixth distinct
 *    wire-shape variant in the cohort and the first plugin to publish
 *    on the EU-region subdomain. See Spec 052 § 10 D-04.
 *
 * Description-cleanup pipeline `stripHtmlTags(decodeHtmlEntities(content))`
 * is identical to Buildkite's because Ramp Network's `content` is also
 * HTML-entity-encoded (`&lt;div&gt;...&quot;...`) — confirmed via run
 * #262's HTTP probe of the live API where the first job's `content`
 * starts with `&lt;div class=&quot;content-intro&quot;&gt;&lt;h2&gt;
 * &lt;strong&gt;Join the Web3 revolution at Ramp Network!&lt;/strong&gt;
 * &lt;/h2&gt;` (Spec 052 § 10 D-08).
 *
 * Brand-name pin (`'Ramp Network'`) matches the wire `company_name`
 * byte-for-byte — same as Buildkite / Mercury / CircleCI; first plugin
 * in the cohort to pin a multi-word brand-name string literal containing
 * an inter-word ASCII space (Spec 052 § 10 D-09).
 */
const COMPANY_NAME = 'Ramp Network';
const ID_PREFIX = 'rampnetwork-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'rampnetwork', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.RAMPNETWORK,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class RampNetworkService implements IScraper {
  private readonly logger = new Logger(RampNetworkService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Ramp Network');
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
      this.logger.log(`Ramp Network: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.RAMPNETWORK;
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

    this.logger.log(`Ramp Network: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
