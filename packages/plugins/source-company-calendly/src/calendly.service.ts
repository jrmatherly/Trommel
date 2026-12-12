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
 * Calendly LLC — operator of the dominant scheduling-automation
 * platform pioneered around the meeting-link-and-availability
 * data model (founded by Tope Awotona in 2013 in Atlanta;
 * raised $350M+ across rounds led by OpenView Venture Partners
 * and Iconiq Capital at a peak $3B valuation in 2021; ships a
 * freemium B2C scheduling-link product + a B2B Calendly-for-
 * Teams enterprise-scheduling platform across the productivity-
 * software segment — alongside competitors Doodle, Cal.com,
 * Acuity Scheduling, Microsoft Bookings, and Google Appointment
 * Schedules — with a hybrid distributed workforce concentrated
 * in Atlanta and Remote US) — publishes its consolidated
 * careers board through Greenhouse at the bare slug `calendly`
 * (the lowercase brand name; case-symmetric with the wire
 * `company_name === 'Calendly'`; see Spec 080 § 10 D-05). The
 * wire `company_name` is the literal single-token bare-brand
 * string `'Calendly'` byte-for-byte (8 bytes; case-symmetric
 * with the lowercase slug).
 *
 * **One structural deviation from the Bitwarden (Spec 079)
 * template** — D-04 wire-shape variant 2 (canonical Greenhouse
 * host; Calendly returns to baseline shape after Bitwarden's
 * variant-18 first-cohort observation). All other axes share
 * with Bitwarden: D-08 entity-decode-then-tag-strip, D-09
 * omitted with case-symmetric bare-brand wire, D-10 applied
 * (Calendly 1/20 padded ~5.0 %; Bitwarden 1/11 padded ~9.1 %
 * — Calendly's posting hygiene slightly cleaner), D-11 fully-
 * clean department pass-through.
 *
 *   1. **D-04 — wire-shape variant 2 (canonical Greenhouse
 *      host).** Calendly's tenant publishes its `absolute_url`
 *      on the canonical Greenhouse variant-2 shape
 *      `https://job-boards.greenhouse.io/calendly/jobs/<id>` —
 *      the baseline shape used by the majority of cohort
 *      plugins from Klaviyo onwards. Calendly **returns to
 *      baseline** after Bitwarden's first-cohort variant-18
 *      observation in Spec 079. No new variant introduced.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte;
 *      the **fallback** `jobUrl` constructor (when Greenhouse
 *      omits `absolute_url`) reconstructs the same canonical
 *      variant-2 form `https://job-boards.greenhouse.io/calendly/jobs/<id>`
 *      (deterministic given the listing ID — no defence-in-
 *      depth divergence between wire and fallback, distinct
 *      from Bitwarden's variant-18 wire form vs variant-2
 *      fallback split).
 *
 * Shared with Bitwarden:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Calendly's
 *     `content` is HTML-entity-encoded (`&lt;div class=&quot;
 *     content-intro&quot;&gt;&lt;h4&gt;&lt;strong&gt;What's in
 *     it for you?&amp;nbsp;&lt;/strong&gt;&lt;/h4&gt;`), so
 *     the plugin decodes entities BEFORE stripping tags.
 *     **Thirty-sixth** plugin in the cohort to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Calendly'` byte-for-byte (the single-
 *     token bare brand name; case-symmetric with the lowercase
 *     slug `calendly` — same shape as Bitwarden `'Bitwarden'` /
 *     Udemy `'Udemy'` / Carta `'Carta'` / Lattice `'Lattice'`);
 *     no legal-entity suffix on the wire — distinct from the
 *     legal-entity name "Calendly LLC" that may appear in
 *     corporate filings. The plugin reads `listing.company_name`
 *     directly with `'Calendly'` as a defensive fallback.
 *     **Thirtieth cohort plugin to omit D-09**, returning to
 *     the case-symmetric bare-brand wire form (after the seven
 *     slug/wire asymmetry cases — Ramp Network, Scale AI,
 *     fuboTV, Honeycomb, MasterClass, Maven Clinic, and Stitch
 *     Fix).
 *
 *   - **D-10 — wire-title `.trim()` applied.** 1 of 20 wire titles
 *     in the run-290 probe carries trailing ASCII-space padding
 *     (`'Sr. Director, Engineering '` — single-trailing-space-
 *     padded; ~5.0 % pad rate; lower than Bitwarden's 9.1 %
 *     rate — slightly cleaner posting hygiene). The plugin
 *     applies `.trim()` to the wire `title` before downstream
 *     filters and emit. **Nineteenth cohort plugin to apply
 *     D-10** (after Brex, Buildkite, ZoomInfo, Attentive,
 *     Elastic, Intercom, Mixpanel, Faire, Carta, ClassPass,
 *     Epic Games, Flexport, fuboTV, Glossier, Honeycomb,
 *     Maven Clinic, Stitch Fix, Udemy, and Bitwarden).
 *
 *   - **D-11 — fully-clean department pass-through.** Calendly's
 *     wire department names are 0 of 20 padded (0 % pad rate —
 *     `'Marketing'`, `'Engineering'`, `'Product'`, `'Customer
 *     Experience'`, `'Security'` — clean single-token and
 *     multi-token forms). The plugin emits the wire
 *     `departments[0].name` byte-for-byte without a `.trim()`
 *     (the pass-through is a no-op on the clean wire data; if
 *     Calendly adds padding upstream in the future, the pass-
 *     through observability lock catches the diff in the unit
 *     tests).
 */
const COMPANY_NAME = 'Calendly';
const ID_PREFIX = 'calendly-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'calendly', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.CALENDLY,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class CalendlyService implements IScraper {
  private readonly logger = new Logger(CalendlyService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Calendly');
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
      this.logger.log(`Calendly: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.CALENDLY;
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

    this.logger.log(`Calendly: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
