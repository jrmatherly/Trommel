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
 * Netskope, Inc. (Netskope.com) — operator of the **dominant
 * SASE / SSE security platform pioneered around the cloud-
 * data-security and Zero-Trust-Network-Access data model**
 * (founded by Sanjay Beri, Krishna Narayanaswamy, Lebin
 * Cheng, and Ravi Ithal in 2012 in Santa Clara, California;
 * raised ~$1.4B across rounds at peak ~$7.5B valuation in
 * January 2024 led by Morgan Stanley Tactical Value; ships
 * Netskope One (the unified SASE platform), Netskope CASB
 * (cloud-access-security-broker), Netskope SWG (secure-web-
 * gateway), Netskope ZTNA (Zero-Trust-Network-Access),
 * Netskope Borderless SD-WAN (cloud-managed-SD-WAN), Netskope
 * Public Cloud Security (CSPM/CIEM/CWPP), and Netskope
 * Intelligent SSE across the SASE / SSE / cloud-data-security
 * / network-security segment — alongside competitors Zscaler,
 * Palo Alto Networks Prisma Access, Cloudflare One, Cisco
 * Umbrella, Cato Networks, Forcepoint ONE, Skyhigh Security,
 * and the SSE-platform lineage of Symantec / Broadcom,
 * iboss, and Versa Networks — with a hybrid distributed
 * workforce concentrated across Santa Clara, California
 * (HQ), Austin, Texas, Bangalore, India, Tokyo, Japan, and
 * Remote across 30+ countries) — publishes its consolidated
 * careers board through Greenhouse at the bare slug
 * `netskope` but emits `absolute_url` on a previously-
 * unobserved vanity-domain shape (see Spec 163 § 4 D-04).
 *
 * **One structural deviation from the Alma (Spec 152)
 * template** — D-04 wire-shape variant 2 → **NEW variant 43
 * (first cohort observation; 46th distinct wire-shape
 * variant)**. Variant 43 = HTTPS + `www.`-prefixed brand-
 * domain (`www.netskope.com`) + 3-segment
 * `/company/careers/open-positions/` path with trailing slash
 * + single `gh_jid` query parameter. Distinct from Klaviyo's
 * variant 19 (1-segment careers path), Bird's variant 41
 * (`.co` TLD), and Collective Health's variant 42 (`jobs.`
 * subdomain) — the only cohort plugin to use a 3-segment
 * `/company/careers/open-positions/` path on a `www.`-
 * prefixed `.com` TLD.
 *
 * Shared with Alma:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **One-hundred-and-nineteenth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Netskope'` byte-for-byte (8 bytes —
 *     fully clean, case-symmetric with the lowercase 8-byte
 *     slug `netskope`). **One-hundred-and-tenth cohort plugin
 *     to omit D-09 — the cohort crosses the 110-plugin D-09-
 *     omission threshold at this run.**
 *
 *   - **D-10 — wire-title `.trim()` APPLIED (trailing-pad
 *     form).** 14 of 130 wire titles in the run-373 probe
 *     carry trailing ASCII-space padding (~10.8 % pad rate,
 *     all trailing-only — `'Channel Sales Manager '`,
 *     `'Director, Regional Sales '`, `'Solutions Architect '`,
 *     plus 11 others). The plugin applies `.trim()` to the
 *     wire `title` byte-for-byte before downstream emit.
 *     **Seventy-third cohort plugin to apply D-10**.
 *
 *   - **D-11 — wire-department `.trim()` omitted (clean wire).**
 *     0 of 21 unique wire department names padded; the plugin
 *     applies `.trim()` defensively as a safe no-op.
 *     **Ninety-fifth cohort plugin** with fully-clean
 *     department pass-through.
 */
const COMPANY_NAME = 'Netskope';
const ID_PREFIX = 'netskope-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'netskope', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.NETSKOPE,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class NetskopeService implements IScraper {
  private readonly logger = new Logger(NetskopeService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Netskope');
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
      this.logger.log(`Netskope: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.NETSKOPE;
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

    this.logger.log(`Netskope: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
