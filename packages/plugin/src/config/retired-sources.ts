import { Site } from '@ever-jobs/models';
import { DISABLED_SOURCES_ENV_VAR, readDisabledSources } from './disabled-sources';
import { MISSING_CREDENTIALS_DETAIL } from './credentials';
import { isOutsideMarkets, OUTSIDE_MARKETS_DETAIL, readMarkets } from './source-markets';

/**
 * Sources this release never registers, whatever the environment says, each
 * with the question that retired it and the release that deletes it
 * (Spec 10022, Q-159; Spec 10035, Q-162; Spec 10038, Q-163). Discovery skips them as it skips
 * {@link DISABLED_SOURCES_ENV_VAR}, and nothing re-enables them. Their packages
 * and `Site` values stay until `removeIn`, so a request that still names one
 * passes validation and gets a `not_registered` row.
 */
export const RETIREMENTS: Readonly<Partial<Record<Site, { question: string; removeIn: string }>>> = Object.freeze({
  // "As of September 2026, jobs.drupal.org is no longer available."
  [Site.DRUPALJOBS]: { question: 'Q-162', removeIn: '0.10.0' },
  // The GraphQL endpoint redirects to a works-hub.com 404.
  [Site.FUNCTIONALWORKS]: { question: 'Q-162', removeIn: '0.10.0' },
  // Cloudflare error 1014 (CNAME cross-user banned) on every request.
  [Site.CRUNCHBOARD]: { question: 'Q-162', removeIn: '0.10.0' },
  // The feed and the home page are 404.
  [Site.ANDROIDJOBS]: { question: 'Q-162', removeIn: '0.10.0' },
  // Spec 10038: boards that cannot return jobs within the crawl policy.
  // "iOS Dev Jobs is no longer active" on the home page since 2026-03-10.
  [Site.IOSDEVJOBS]: { question: 'Q-163', removeIn: '0.11.0' },
  // The feed returns 500; its last RSS was in 2022.
  [Site.JOBSACUK]: { question: 'Q-163', removeIn: '0.11.0' },
  // The public token is gone; a new one needs a captcha form.
  [Site.WEB3CAREER]: { question: 'Q-163', removeIn: '0.11.0' },
  // A DataDome captcha for our User-Agent; robots.txt disallows the browser fallback's page.
  [Site.MONSTER]: { question: 'Q-163', removeIn: '0.11.0' },
  // The same captcha wall as Monster.
  [Site.CAREERBUILDER]: { question: 'Q-163', removeIn: '0.11.0' },
  // The API address is a 404 while the site is up.
  [Site.AUTHENTICJOBS]: { question: 'Q-163', removeIn: '0.11.0' },
  // No new API registrations, and the plugin's URL and field names are wrong.
  [Site.CAREERONESTOP]: { question: 'Q-163', removeIn: '0.11.0' },
});

export const RETIRED_SOURCES: readonly Site[] = Object.freeze(Object.keys(RETIREMENTS) as Site[]);

export function isRetiredSource(site: string): boolean {
  return site in RETIREMENTS;
}

/** The `detail` of a retired source's `not_registered` row: `retired (<question>)`. */
export function retiredDetail(site: string): string | undefined {
  const retirement = RETIREMENTS[site as Site];
  return retirement ? `retired (${retirement.question})` : undefined;
}

const DISABLED_SOURCE_DETAIL = `disabled by ${DISABLED_SOURCES_ENV_VAR}`;
const UNREGISTERED_SOURCE_DETAIL = 'not registered';

/** Every `detail` {@link notRegisteredDetail} can return. */
const NAMED_UNREGISTERED_DETAILS: ReadonlySet<string> = new Set([
  ...RETIRED_SOURCES.map((site) => retiredDetail(site) as string),
  DISABLED_SOURCE_DETAIL,
  OUTSIDE_MARKETS_DETAIL,
  MISSING_CREDENTIALS_DETAIL,
  UNREGISTERED_SOURCE_DETAIL,
]);

/**
 * Why a site has no registered scraper, for its `not_registered` row: retired,
 * listed in {@link DISABLED_SOURCES_ENV_VAR}, outside `EVER_JOBS_MARKETS`
 * (Spec 10032), or none of those, in that order.
 */
export function notRegisteredDetail(site: string, env: NodeJS.ProcessEnv = process.env): string {
  const retired = retiredDetail(site);
  if (retired) return retired;
  if (readDisabledSources(env).has(site as Site)) return DISABLED_SOURCE_DETAIL;
  if (isOutsideMarkets(site, readMarkets(env))) return OUTSIDE_MARKETS_DETAIL;
  return UNREGISTERED_SOURCE_DETAIL;
}

/**
 * Is this the row the search adds for a named site with no registered scraper
 * (Spec 10022)? Such a site never ran. A plugin that ran and reports
 * `not_registered` for a missing backend (Spec 1680) carries its own detail,
 * so it is not one of these.
 */
export function isNamedUnregisteredRow(row: { reason: string; detail?: string | null }): boolean {
  return row.reason === 'not_registered' && row.detail != null && NAMED_UNREGISTERED_DETAILS.has(row.detail);
}
