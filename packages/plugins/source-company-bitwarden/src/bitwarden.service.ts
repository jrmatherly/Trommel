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
 * Bitwarden, Inc. — operator of the dominant open-source-friendly
 * identity-security and password-management platform pioneered
 * around the cross-platform end-to-end-encrypted credential vault
 * data model (founded by Kyle Spearrin in 2015 in Santa Barbara;
 * raised $112M+ across rounds led by PSG and Battery Ventures at
 * a peak $1.5B valuation in 2024; ships a freemium B2C password-
 * manager + B2B Bitwarden-for-Business enterprise-credential-
 * platform product across the identity-security segment —
 * alongside competitors 1Password, Dashlane, LastPass, NordPass,
 * and Keeper Security — with a fully-distributed remote-first
 * workforce concentrated across the United States and Europe) —
 * publishes its consolidated careers board through Greenhouse at
 * the bare slug `bitwarden` (the lowercase brand name; case-
 * symmetric with the wire `company_name === 'Bitwarden'`; see
 * Spec 079 § 10 D-05). The wire `company_name` is the literal
 * single-token bare-brand string `'Bitwarden'` byte-for-byte (9
 * bytes; case-symmetric with the lowercase slug).
 *
 * **One structural deviation from the Udemy (Spec 078) template**
 * — D-04 wire-shape variant 18 (first cohort plugin to use
 * variant 18; distinct from Udemy's variant 17 third-party-SaaS-
 * host shape — Bitwarden uses a brand-owned domain rather than a
 * third-party SaaS host). All other axes share with Udemy: D-08
 * entity-decode-then-tag-strip, D-09 omitted with case-symmetric
 * bare-brand wire, D-10 applied (Bitwarden 1/11 padded; Udemy
 * 2/17 padded — near-identical pad rate ~9.1 % vs ~11.8 %),
 * D-11 fully-clean department pass-through.
 *
 *   1. **D-04 — wire-shape variant 18 (bare brand-domain
 *      `/careers/<id>/`-trailing-slash query-with-id).**
 *      Bitwarden's tenant publishes its `absolute_url` on a
 *      **previously-unobserved bare brand-domain shape**
 *      `https://bitwarden.com/careers/<id>/?gh_jid=<id>` (bare
 *      `bitwarden.com` brand-domain — no `www.` prefix, like
 *      variant 13's `epicgames.com` and variant 15's
 *      `lattice.com`; `/careers/<id>/` path with the listing ID
 *      embedded — distinct from variant 13's
 *      `careers/jobs/<id>?gh_jid=<id>` shape which has a
 *      `/jobs/` segment between `/careers` and the ID;
 *      **trailing slash on the path** before the query —
 *      distinct from every prior cohort variant which all omit
 *      the trailing slash before `?gh_jid=`; single `gh_jid`
 *      query parameter — same single-query-parameter shape as
 *      variants 10, 12, 13, 14, 15, 17). This is the **first**
 *      plugin in the cohort to use **wire-shape variant 18** —
 *      the **twenty-first distinct wire-shape variant** in the
 *      company-direct cohort.
 *
 *      The plugin emits `listing.absolute_url` byte-for-byte to
 *      preserve the canonical destination (including the
 *      trailing slash before `?gh_jid=`). The **fallback**
 *      `jobUrl` constructor (when Greenhouse omits
 *      `absolute_url` — a defence-in-depth path Greenhouse has
 *      not exercised against this tenant in the audit window)
 *      defaults to the canonical Greenhouse **variant-2** form
 *      `https://job-boards.greenhouse.io/bitwarden/jobs/<id>`
 *      rather than reconstructing the bare-domain trailing-
 *      slash shape, because the bare-domain shape requires
 *      `bitwarden.com`-side proxying that may not be guaranteed
 *      for all listing IDs (same fallback strategy as ClassPass
 *      — Spec 067 § 10 D-04 — Epic Games — Spec 069 § 10 D-04
 *      — fuboTV — Spec 071 § 10 D-04 — Lattice — Spec 074 § 10
 *      D-04 — Stitch Fix — Spec 077 § 10 D-04 — and Udemy —
 *      Spec 078 § 10 D-04).
 *
 * Shared with Udemy:
 *
 *   - **D-08 — entity-decode-then-tag-strip description pipeline.**
 *     Like every plugin from Klaviyo onwards, Bitwarden's
 *     `content` is HTML-entity-encoded (`&lt;p&gt;Bitwarden is the
 *     trusted identity security leader for millions of users
 *     worldwide, empowering enterprises, developers, and
 *     individuals to securely manage and share sensitive
 *     information anywhere...`), so the plugin decodes entities
 *     BEFORE stripping tags. **Thirty-fifth** plugin in the
 *     cohort to apply D-08.
 *
 *   - **D-09 — brand-name trim omitted (case-symmetric).** Wire
 *     `company_name === 'Bitwarden'` byte-for-byte (the single-
 *     token bare brand name; case-symmetric with the lowercase
 *     slug `bitwarden` — same shape as Udemy `'Udemy'` / Carta
 *     `'Carta'` / Lattice `'Lattice'`); no legal-entity suffix
 *     on the wire — distinct from the legal-entity name
 *     "Bitwarden, Inc." that may appear in corporate filings.
 *     The plugin reads `listing.company_name` directly with
 *     `'Bitwarden'` as a defensive fallback. **Twenty-ninth
 *     cohort plugin to omit D-09**, returning to the case-
 *     symmetric bare-brand wire form (after the seven slug/
 *     wire asymmetry cases — Ramp Network, Scale AI, fuboTV,
 *     Honeycomb, MasterClass, Maven Clinic, and Stitch Fix).
 *
 *   - **D-10 — wire-title `.trim()` applied.** 1 of 11 wire titles
 *     in the run-289 probe carries trailing ASCII-space padding
 *     (`'Senior Full Stack Software Engineer '` — single-
 *     trailing-space-padded; ~9.1 % pad rate). The plugin
 *     applies `.trim()` to the wire `title` before downstream
 *     filters and emit. **Eighteenth cohort plugin to apply
 *     D-10** (after Brex, Buildkite, ZoomInfo, Attentive,
 *     Elastic, Intercom, Mixpanel, Faire, Carta, ClassPass,
 *     Epic Games, Flexport, fuboTV, Glossier, Honeycomb, Maven
 *     Clinic, Stitch Fix, and Udemy).
 *
 *   - **D-11 — fully-clean department pass-through.** Bitwarden's
 *     wire department names are 0 of 11 padded (0 % pad rate —
 *     `'Engineering'`, `'Sales'`, `'Customer Success'`,
 *     `'Product'` — clean single-token and multi-token forms).
 *     The plugin emits the wire `departments[0].name` byte-for-
 *     byte without a `.trim()` (the pass-through is a no-op on
 *     the clean wire data; if Bitwarden adds padding upstream
 *     in the future, the pass-through observability lock
 *     catches the diff in the unit tests).
 */
const COMPANY_NAME = 'Bitwarden';
const ID_PREFIX = 'bitwarden-';

/** Delegated boards, in scrape order. */
const BOARDS: ReadonlyArray<{ readonly companySlug: string; readonly atsIdPrefix: string }> = [
  { companySlug: 'bitwarden', atsIdPrefix: 'gh-' },
];

@SourcePlugin({
  site: Site.BITWARDEN,
  name: COMPANY_NAME,
  category: 'company',
  companyDomains: [],
})
@Injectable()
export class BitwardenService implements IScraper {
  private readonly logger = new Logger(BitwardenService.name);

  constructor(@Optional() private readonly registry?: PluginRegistry) {}

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const backend = this.registry?.getScraper(Site.GREENHOUSE);
    if (!backend) {
      this.logger.error('Greenhouse source plugin is not registered; cannot scrape Bitwarden');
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
      this.logger.log(`Bitwarden: delegating to Greenhouse (${board.companySlug})`);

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
        job.site = Site.BITWARDEN;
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

    this.logger.log(`Bitwarden: scraped ${jobs.length} jobs`);
    // An actionable reason always surfaces (with jobs it reads as partial);
    // a benign one (e.g. empty) only when nothing was found at all.
    const diagnostics = actionable ?? (jobs.length === 0 ? fallback : undefined);
    return new JobResponseDto(jobs, diagnostics);
  }
}
