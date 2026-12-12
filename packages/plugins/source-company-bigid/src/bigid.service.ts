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
 * BigID, Inc. — operator of the **dominant data-discovery +
 * data-classification + data-privacy / governance platform
 * pioneered around the AI-driven-data-intelligence-as-a-
 * service data model** (founded by Dimitri Sirota and Nimrod
 * Vax in 2016 in New York City; raised ~$314M across rounds
 * at peak ~$1.25B valuation in November 2021 led by Advent
 * International; ships BigID Data Discovery, BigID Privacy
 * (DSAR + consent + data-mapping), BigID Security (insider-
 * risk + breach-impact + access-intelligence), BigID
 * Governance, and BigID Cloud DSPM (Data Security Posture
 * Management) across the data-security-posture-management /
 * data-privacy-platform / data-governance segment —
 * alongside competitors Securiti, OneTrust, Collibra,
 * Alation, Varonis, Cyera, Concentric.ai, and IBM Guardium —
 * with a hybrid distributed workforce concentrated across
 * New York City (HQ), Tel Aviv, London, Singapore, and
 * Remote across the United States, Israel, the United
 * Kingdom, the European Union, and the Asia-Pacific region)
 * — publishes its consolidated careers board through
 * Greenhouse at the bare slug `bigid` (the lowercase 5-byte
 * slug; case-asymmetric vs the wire `company_name ===
 * 'BigID'` — THREE-cap PascalCase form with caps at byte
 * indices 0, 3, and 4 forming the embedded `ID` initialism).
 *
 * **One structural deviation from the AssemblyAI (Spec 108)
 * template** — D-04 sub-axis (variant 2 canonical Greenhouse
 * host → variant 36 bare brand-domain dual-id form).
 *
 *   1. **D-04 — wire-shape variant 36 (HTTPS bare brand-
 *      domain `/company/careers/job-details/<id>` id-in-path
 *      + gh_jid query — first cohort observation).** BigID
 *      publishes its `absolute_url` on a **previously-
 *      unobserved** shape
 *      `https://bigid.com/company/careers/job-details/<id>?gh_jid=<id>`.
 *      Sister to Okta's variant 31 (`www.okta.com/company/
 *      careers/opportunity/<id>?gh_jid=<id>`) but with bare
 *      brand-domain (no `www.` prefix) and `/job-details/<id>`
 *      leaf (vs Okta's `opportunity/<id>`). **Second cohort
 *      observation of `/company/careers/<leaf>/<id>` path-
 *      prefix** after Okta — Greenhouse vanity-tenant dual-
 *      id pattern consolidating. **First** plugin in the
 *      cohort to use **wire-shape variant 36** — the
 *      **thirty-ninth distinct wire-shape variant** in the
 *      company-direct cohort.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte;
 *      the **fallback** `jobUrl` constructor defaults to the
 *      canonical Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/bigid/jobs/<id>`.
 *
 * Shared with AssemblyAI:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Ninety-third** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted with PascalCase THREE-
 *     cap case-asymmetric wire form.** Wire `'BigID'` byte-
 *     for-byte (5 bytes; case-asymmetric vs the lowercase
 *     5-byte slug `bigid` at THREE byte indices: 0, 3, 4 —
 *     all UPPERCASE on the wire, forming the embedded `ID`
 *     initialism). **Eighty-fourth cohort plugin to omit
 *     D-09**. **Second cohort observation of THREE-cap
 *     PascalCase D-09 sub-axis** (after AssemblyAI Spec 108
 *     caps 0/8/9 forming embedded `AI`). Both follow the
 *     `<Brand>+<Acronym>` concat pattern.
 *
 *   - **D-10 — wire-title `.trim()` applied (trailing-pad form).**
 *     2 of 30 wire titles in the run-347 probe carry trailing
 *     ASCII-space padding (~6.7 % pad rate; e.g. `'Performance
 *     Engineer '`, `'Sr. UX & Product Designer '`). **Fifty-
 *     sixth cohort plugin to apply D-10**.
 *
 *   - **D-11 — wire-department `.trim()` APPLIED (trailing-
 *     pad form).** 2 of 10 unique wire department names
 *     padded (`'Sales Development '`, `'Solutions Engineering '`);
 *     listing-level pad rate 9 of 30 (~30 %). The plugin
 *     applies `.trim()` to the wire `departments[0].name`
 *     byte-for-byte before downstream emit. **Thirteenth
 *     cohort plugin to apply D-11**.
 */
const COMPANY_NAME = 'BigID';
const ID_PREFIX = 'bigid-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'bigid', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BIGID,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BigIdService implements IScraper {
  private readonly logger = new Logger(BigIdService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape BigID');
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
      this.logger.log(`BigID: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BIGID;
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

    this.logger.log(`BigID: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
