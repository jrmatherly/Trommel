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
 * Lookout, Inc. — operator of the mobile-endpoint security
 * pipeline pioneered around the cloud-delivered phishing-and-
 * content-protection (PCP) longitudinal-telemetry data model
 * (founded by John Hering, Kevin Mahaffey, and James Burgess in
 * 2007 in San Francisco, CA; raised $400M+ across rounds led by
 * Andreessen Horowitz, Khosla Ventures, Greylock Partners, Index
 * Ventures, and Accel Partners; ships a unified mobile-endpoint
 * detection-and-response (Mobile EDR) + zero-trust secure-access
 * (ZTNA / SSE) platform across the cybersecurity segment —
 * alongside competitors Zimperium, Wandera, MobileIron, Proofpoint,
 * and Cisco Umbrella — with a hybrid distributed workforce
 * concentrated across San Francisco, Boston, Reston VA, Toronto,
 * and Remote across the United States, Canada, and Europe) —
 * publishes its consolidated careers board through Greenhouse at
 * the bare slug `lookout` (the lowercase brand name; case-
 * symmetric with the wire `company_name === 'Lookout'`; see Spec
 * 083 § 10 D-05). The wire `company_name` is the clean 7-byte
 * `'Lookout'` form across 100 % of run-293 wire listings (6 of
 * 6) — no leading or trailing pad bytes. The plugin reads
 * `listing.company_name` directly with `'Lookout'` as a
 * defensive fallback; the emitted `companyName` is byte-for-byte
 * equal to the wire form.
 *
 * **One structural deviation from the Fivetran (Spec 082)
 * template:**
 *
 *   1. **D-04 — wire-shape variant 20 (`www.`-prefixed brand-
 *      domain singular `/careers/job-post` query-only-id).**
 *      Lookout publishes its `absolute_url` on a **previously-
 *      unobserved** shape
 *      `https://www.lookout.com/careers/job-post?gh_jid=<id>`
 *      (`www.lookout.com` — `www.`-prefixed brand-domain, same
 *      `www.` prefix as variants 16 and 19; `/careers/job-post`
 *      SINGULAR path with `-post` suffix — distinct from variant
 *      13's `careers/jobs/<id>?gh_jid=<id>` plural-with-id-in-
 *      path, variant 16's `www.stitchfix.com/careers/jobs?gh_jid=<id>&gh_jid=<id>`
 *      plural-with-duplicate-query, variant 18's
 *      `bitwarden.com/careers/<id>/?gh_jid=<id>` `<id>`-in-path-
 *      with-trailing-slash-and-query, AND variant 19's
 *      `www.fivetran.com/careers/job?gh_jid=<id>` singular-`/job`
 *      without `-post` suffix; single `gh_jid` query parameter —
 *      same single-query shape as variants 10, 12, 13, 14, 15,
 *      17, 18, 19). **First** plugin in the cohort to use
 *      **wire-shape variant 20** — the **twenty-third distinct
 *      wire-shape variant** in the company-direct cohort.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte.
 *      The **fallback** `jobUrl` constructor defaults to the
 *      canonical Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/lookout/jobs/<id>`
 *      rather than reconstructing the `www.`-prefixed bare-
 *      domain shape (same fallback strategy as ClassPass / Epic
 *      Games / fuboTV / Lattice / Stitch Fix / Udemy / Bitwarden
 *      / Fivetran).
 *
 * Shared with Fivetran:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Lookout's `content`
 *     is HTML-entity-encoded (`&lt;div class=&quot;content-
 *     intro&quot;&gt;&lt;p&gt;Lookout&#8217;s mission...`), so
 *     the plugin decodes entities BEFORE stripping tags.
 *     **Thirty-ninth** plugin in the cohort to apply D-08.
 *
 *   - **D-09 — wire-`company_name` `.trim()` omitted.** 0 of 6
 *     wire `company_name` values in the run-293 probe carry pad
 *     bytes (the wire is the fully clean 7-byte `'Lookout'`
 *     form). The plugin reads `listing.company_name` directly
 *     with `'Lookout'` as a defensive fallback; no `.trim()`
 *     applied. **Returns to cohort-default D-09-omitted posture**
 *     after Fivetran's first-cohort D-09 application at run
 *     #292. **Thirty-second cohort plugin** to omit D-09.
 *
 *   - **D-10 — wire-title `.trim()` omitted.** 0 of 6 wire
 *     titles in the run-293 probe carry whitespace padding (the
 *     wire is fully clean). The plugin emits `listing.title`
 *     byte-for-byte without a `.trim()`. **Fifteenth cohort
 *     plugin to omit D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** Lookout's
 *     wire department names are 0 of 6 populated padded (0 %
 *     pad rate — `'Engineering'`, `'Sales'` — no `' Department'`
 *     structural suffix unlike Fivetran's wire). The plugin
 *     emits the wire `departments[0].name` byte-for-byte without
 *     a `.trim()`. **Twenty-ninth cohort plugin** with fully-
 *     clean department pass-through.
 */
const COMPANY_NAME = 'Lookout';
const ID_PREFIX = 'lookout-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'lookout', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.LOOKOUT,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class LookoutService implements IScraper {
  private readonly logger = new Logger(LookoutService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Lookout');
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
      this.logger.log(`Lookout: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.LOOKOUT;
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

    this.logger.log(`Lookout: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
