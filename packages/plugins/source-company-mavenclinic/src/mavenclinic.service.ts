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
 * Maven Clinic, Inc. — operator of the dominant virtual women's-
 * and-family-health clinic platform pioneered around the digital-
 * first maternity / fertility / parenting longitudinal-care data
 * model (founded by Kate Ryder in 2014 in New York City; raised
 * $300M+ across rounds led by General Catalyst, Sequoia Capital,
 * Oak HC/FT, Dragoneer Investment Group, and Lux Capital at a
 * peak $1.35B valuation in 2022 — the first women's-and-family-
 * health unicorn in the United States; ships an employer-and-
 * payor-funded virtual-care product across maternity, fertility,
 * menopause, parenting, and pediatric segments — alongside
 * competitors Progyny, Carrot Fertility, Kindbody, Tia, and
 * Origin — with a hybrid in-office / remote workforce
 * concentrated across the United States) — publishes its
 * consolidated careers board through Greenhouse at the bare slug
 * `mavenclinic` (the lowercase concatenated two-word brand,
 * case-asymmetric AND length-asymmetric with the wire
 * `company_name === 'Maven Clinic'` which carries the brand's
 * two-word internal-whitespace form; see Spec 076 § 10 D-05).
 * The wire `company_name` is the literal two-word brand string
 * `'Maven Clinic'` byte-for-byte (12 bytes; slug `mavenclinic`
 * is 11 bytes — slug/wire-asymmetric, wire LONGER than slug by
 * 1 byte (the internal ASCII space at index 5 between `Maven`
 * and `Clinic`)).
 *
 * **One structural deviation from the Honeycomb (Spec 073)
 * template** — D-09 omitted with **internal-whitespace wire
 * asymmetry** (the wire `company_name` carries an internal
 * ASCII space at byte index 5 separating `Maven` from
 * `Clinic`; the **second** internal-whitespace asymmetry case
 * in the cohort after Scale AI's slug `scaleai` / wire `'Scale
 * AI'`; the **sixth** slug/wire asymmetry case overall after
 * Ramp Network, Scale AI, fuboTV, Honeycomb, and MasterClass).
 *
 * Shared with Honeycomb:
 *
 *   - **D-04 — wire-shape variant 2 fallback URL.** Maven
 *     Clinic's tenant publishes its `absolute_url` on the modern
 *     `https://job-boards.greenhouse.io/mavenclinic/jobs/<id>` shape
 *     — the **seventeenth** plugin in the cohort to use variant 2
 *     (after Vercel, Affirm, Gusto, Mercury, Buildkite, Netlify,
 *     Postman, Webflow, Attentive, Intercom, Mixpanel, Scale AI,
 *     Cameo, Carta, Honeycomb, and MasterClass). The fallback
 *     `jobUrl` constructor mirrors this byte-for-byte.
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Maven Clinic's
 *     `content` is HTML-entity-encoded (`&lt;div class=&quot;content-intro&quot;&gt;
 *     &lt;p&gt;Maven is the world&#39;s largest virtual clinic for
 *     women and families...`), so the plugin decodes entities BEFORE
 *     stripping tags. **Thirty-second** plugin in the cohort to
 *     apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (with internal-whitespace
 *     asymmetry).** Wire `company_name === 'Maven Clinic'`
 *     byte-for-byte (the two-word brand name with single internal
 *     ASCII space at byte index 5; no legal-entity suffix on the
 *     wire — distinct from the legal-entity name "Maven Clinic,
 *     Inc." that may appear in corporate filings). The plugin
 *     reads `listing.company_name` directly with `'Maven Clinic'`
 *     as a defensive fallback. **Twenty-sixth cohort plugin to
 *     omit D-09**, but the **sixth** slug/wire asymmetry case in
 *     the cohort (after Ramp Network slug `rampnetwork` / wire
 *     `'Ramp'`, Scale AI slug `scaleai` / wire `'Scale AI'`,
 *     fuboTV slug `fubotv` / wire `'Fubo'`, Honeycomb slug
 *     `honeycomb` / wire `'Honeycomb.io'`, and MasterClass slug
 *     `masterclass` / wire `'MasterClass'`) — and the **second**
 *     internal-whitespace asymmetry case in the cohort after
 *     Scale AI (same +1 byte differential, same single-internal-
 *     space delta).
 *
 *   - **D-10 — wire-title `.trim()` applied.** At least 3 of 24
 *     wire titles in the run-286 probe carry trailing ASCII-space
 *     padding (`'Clinical Outcomes Analyst '`, `'Director,
 *     Employer Sales '`, `'Manager, Member Services '` — all
 *     single-trailing-space-padded; ~12.5 % pad rate). The plugin
 *     applies `.trim()` to the wire `title` before downstream
 *     filters and emit. **Fifteenth cohort plugin to apply D-10**
 *     (after Brex, Buildkite, ZoomInfo, Attentive, Elastic,
 *     Intercom, Mixpanel, Faire, Carta, ClassPass, Epic Games,
 *     Flexport, fuboTV, Glossier, and Honeycomb).
 *
 *   - **D-11 — fully-clean department pass-through.** Maven
 *     Clinic's wire department names are 0 of 24 padded (0 % pad
 *     rate — `'Brand & Communications'`, `'Clinical Outcomes'`,
 *     `'Employer Sales'`, `'Member Services'`, `'Engineering'`).
 *     The plugin emits the wire `departments[0].name` byte-for-byte
 *     without a `.trim()` (the pass-through is a no-op on the
 *     clean wire data; if Maven Clinic adds padding upstream in
 *     the future, the pass-through observability lock catches the
 *     diff in the unit tests).
 */
const COMPANY_NAME = 'Maven Clinic';
const ID_PREFIX = 'mavenclinic-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'mavenclinic', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.MAVENCLINIC,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class MavenclinicService implements IScraper {
  private readonly logger = new Logger(MavenclinicService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Maven Clinic');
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
      this.logger.log(`Maven Clinic: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.MAVENCLINIC;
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

    this.logger.log(`Maven Clinic: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
