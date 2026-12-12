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
 * Vonage Holdings Corp. — operator of the **dominant CPaaS /
 * UCaaS / contact-center platforms pioneered around the SIP-
 * trunking / programmable-voice / programmable-messaging /
 * programmable-video data model** (founded by Jeff Pulver and
 * Daniel Borislow in 2001 in Holmdel NJ; public on the NYSE
 * from May 2006 IPO at $16/share until July 2022 acquisition
 * by Ericsson for $6.2B / $21/share; ships Vonage Business
 * Communications (UCaaS), Vonage Communications APIs (Voice /
 * Messages / Video / Verify / Number Insight / In-app
 * Messaging / SIP Trunking — Nexmo platform acquired June
 * 2016 for $230M), Vonage Contact Center (NewVoiceMedia
 * acquired October 2018 for $350M), and Vonage AI Studio
 * across the CPaaS / UCaaS / contact-center segment —
 * alongside competitors Twilio, Bandwidth, RingCentral, 8x8,
 * Cisco Webex, Zoom Phone, and Microsoft Teams Phone — with a
 * hybrid distributed workforce concentrated across Holmdel NJ
 * (HQ), San Francisco, London, Aveiro (Portugal), Wrocław
 * (Poland), Tel Aviv, Bangalore, and Remote across the United
 * States, Portugal, Poland, the United Kingdom, the European
 * Union, Israel, India, and the Asia-Pacific region) —
 * publishes its consolidated careers board through Greenhouse
 * at the bare slug `vonage` (the lowercase 6-byte slug; case-
 * symmetric with the wire `company_name === 'Vonage'`; see
 * Spec 119 § 10 D-05).
 *
 * **Zero structural deviations from the Otter (Spec 116)
 * template** — making this the **twenty-third** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. **Run #329 closes out the seventh fresh
 * probe sweep** — Vonage is the 14th and last candidate from
 * the run-316 pool. All five primary axes share with Otter:
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/vonage/jobs/<id>`.
 *     **Thirty-ninth** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Seventy-fifth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Vonage'` byte-for-byte (6 bytes —
 *     fully clean, case-symmetric with the lowercase 6-byte
 *     slug `vonage`). **Sixty-sixth cohort plugin to omit D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     11 of 81 wire titles in the run-329 probe carry trailing
 *     ASCII-space padding (~13.6 % pad rate). All trailing-
 *     only. **Forty-second cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 81
 *     wire department names padded across 19 unique departments
 *     (`'API BU Engineering'`, `'API BU Product'`, `'API
 *     Customer Care'`, `'API In-BU Operations'`, `'API Sales
 *     Development'`, `'Alliances and Channel Sales'`,
 *     `'Americas MME Sales'`, `'Apps BU Engineering'`, `'Apps
 *     Operations'`, `'BI'`, `'COO - R&D'`, `'Carrier
 *     Management'`, plus 7 others — clean multi-token forms
 *     with internal whitespace, hyphens, ampersands, and
 *     acronym prefixes / suffixes). **Sixtieth cohort plugin**
 *     with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Vonage';
const ID_PREFIX = 'vonage-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'vonage', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.VONAGE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class VonageService implements IScraper {
  private readonly logger = new Logger(VonageService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Vonage');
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
      this.logger.log(`Vonage: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.VONAGE;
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

    this.logger.log(`Vonage: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
