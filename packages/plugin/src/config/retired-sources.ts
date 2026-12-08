import { Site } from '@ever-jobs/models';
import { DISABLED_SOURCES_ENV_VAR, readDisabledSources } from './disabled-sources';

/**
 * Sources this release never registers, whatever the environment says
 * (Spec 10022, Q-159). Discovery skips them as it skips
 * {@link DISABLED_SOURCES_ENV_VAR}, and nothing re-enables them. Their packages
 * and `Site` values stay until 0.9.0 deletes them, so a request that still
 * names one passes validation and gets a `not_registered` row.
 */
export const RETIRED_SOURCES: readonly Site[] = Object.freeze([
  // Akamai drops the honest User-Agent; each keyword run waited 60 s on robots.txt.
  Site.NAUKRI,
  // The API answers Cloudflare 504 from everywhere; the apex has no address.
  Site.JOINRISE,
  // Vercel's bot challenge on every path.
  Site.ECHOJOBS,
]);

/** The `detail` of a retired source's `not_registered` row. */
export const RETIRED_SOURCE_DETAIL = 'retired (Q-159)';

const RETIRED = new Set<string>(RETIRED_SOURCES);

export function isRetiredSource(site: string): boolean {
  return RETIRED.has(site);
}

/**
 * Why a site has no registered scraper, for its `not_registered` row: retired,
 * listed in {@link DISABLED_SOURCES_ENV_VAR}, or neither.
 */
export function notRegisteredDetail(site: string, env: NodeJS.ProcessEnv = process.env): string {
  if (isRetiredSource(site)) return RETIRED_SOURCE_DETAIL;
  if (readDisabledSources(env).has(site as Site)) return `disabled by ${DISABLED_SOURCES_ENV_VAR}`;
  return 'not registered';
}
