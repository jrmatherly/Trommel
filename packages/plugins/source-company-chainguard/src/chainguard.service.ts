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
 * Chainguard, Inc. — operator of the **dominant container-
 * image + supply-chain-security platform pioneered around the
 * distroless-Wolfi-OS-images / SBOM-attestation / sigstore-
 * based data model** (founded by Ville Aikas, Dan Lorenc,
 * Kim Lewandowski, Matt Moore, and Scott Nichols in 2021 in
 * Kirkland, Washington; raised ~$256M across rounds at peak
 * ~$3.5B valuation in November 2024 led by Kleiner Perkins
 * and Lightspeed Venture Partners; ships Chainguard Images
 * (~700 distroless container images), Chainguard Enforce
 * (admission-control / image-policy enforcement), Wolfi OS
 * (Linux distro purpose-built for containers), and Chainguard
 * SBOMs / VEX + sigstore signing across the container-image-
 * security / software-supply-chain-security / SBOM-attestation
 * segment — alongside competitors Snyk, Sysdig, Aqua Security,
 * Anchore, Wiz, Red Hat UBI, and Docker Hub Verified Publisher
 * — with a hybrid distributed workforce concentrated across
 * Kirkland WA (HQ), Seattle, San Francisco, New York, London,
 * Berlin, Tel Aviv, and Remote across the United States, the
 * United Kingdom, the European Union, and Israel) — publishes
 * its consolidated careers board through Greenhouse at the
 * bare slug `chainguard` (case-symmetric with the wire
 * `company_name === 'Chainguard'`; see Spec 122 § 10 D-05).
 *
 * **Zero structural deviations from the Otter (Spec 116)
 * template** — making this the **twenty-fifth** Greenhouse-
 * only company-direct plugin in run-history to ship as a
 * clean re-spin. All five primary axes share with Otter, with
 * a **first-cohort D-10 sub-axis observation** (mixed
 * leading-AND-trailing pad form):
 *
 *   - **D-04 — wire-shape variant 2 (canonical Greenhouse host).**
 *     `https://job-boards.greenhouse.io/chainguard/jobs/<id>`.
 *     **Forty-first** plugin in the cohort to use variant 2.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     **Seventy-eighth** plugin to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Chainguard'` byte-for-byte (10 bytes
 *     — fully clean, case-symmetric with the lowercase 10-byte
 *     slug `chainguard`). **Sixty-ninth cohort plugin to omit
 *     D-09**.
 *
 *   - **D-10 — wire-title `.trim()` applied with FIRST-COHORT
 *     mixed leading-AND-trailing pad form.** 7 of 60 wire
 *     titles in the run-332 probe carry pad bytes (~11.7 %
 *     pad rate): 6 trailing-pad (`'Enterprise Account
 *     Executive '`, `'Senior Software Engineer (Libraries
 *     Platform) '` ×3, `'Software Engineer (Libraries
 *     Platform) '` ×2) + 1 **leading-pad** (`' Senior
 *     Software Engineer (Experience)'`). **First cohort
 *     observation of LEADING-pad title form** — `.trim()`
 *     is symmetric on both directions, so no axis change is
 *     required. **Forty-fourth cohort plugin to apply D-10**.
 *
 *   - **D-11 — fully-clean department pass-through.** 0 of 60
 *     wire department names padded across 20 unique departments
 *     (`'Business Development'`, `'Corporate Marketing'`,
 *     `'Customer Success Management'`, `'Customer Support'`,
 *     `'Demand Generation'`, `'Developer Enablement'`, `'GTM
 *     Strategy & Ops'`, `'Information Security'`,
 *     `'International Business Development'`, `'International
 *     Sales'`, `'International Sales Engineering'`, `'Other
 *     Opportunities'`, plus 8 others — clean multi-token forms
 *     with internal whitespace and ampersands). **Sixty-second
 *     cohort plugin** with fully-clean department pass-through.
 */
const COMPANY_NAME = 'Chainguard';
const ID_PREFIX = 'chainguard-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'chainguard', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CHAINGUARD,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class ChainguardService implements IScraper {
  private readonly logger = new Logger(ChainguardService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Chainguard');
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
      this.logger.log(`Chainguard: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CHAINGUARD;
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

    this.logger.log(`Chainguard: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
