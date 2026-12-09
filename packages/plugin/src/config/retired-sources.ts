import { Site } from '@ever-jobs/models';
import { DISABLED_SOURCES_ENV_VAR, readDisabledSources } from './disabled-sources';
import { MISSING_CREDENTIALS_DETAIL } from './credentials';
import { isOutsideMarkets, OUTSIDE_MARKETS_DETAIL, readMarkets } from './source-markets';

/** Why a source is retired, and the release that deletes it. */
export interface Retirement {
  question: string;
  removeIn: string;
}

export type Retirements = Readonly<Partial<Record<Site, Retirement>>>;

/**
 * Sources this release never registers, whatever the environment says, each
 * with the question that retired it and the release that deletes it
 * (Spec 10022, Q-159; Spec 10035, Q-162, deleted by Spec 10042; Spec 10038,
 * Q-163, deleted by Spec 10049; Spec 10052, Q-167; Spec 10054, Q-168; Spec 10055, Q-169). Discovery skips them as it skips
 * {@link DISABLED_SOURCES_ENV_VAR}, and nothing re-enables them. Their packages
 * and `Site` values stay until `removeIn`, so a request that still names one
 * passes validation and gets a `not_registered` row.
 *
 * The tests exercise the retired path with {@link setRetirementsForTesting}.
 */
export const RETIREMENTS: Retirements = Object.freeze({
  // Spec 10052: both endpoints answer our User-Agent with a Cloudflare challenge (2026-12-09).
  [Site.STARTUPJOBS]: { question: 'Q-167', removeIn: '0.13.0' },
  // Spec 10054: its feed answered 500 on all 71 production searches of 2026-12-09.
  [Site.ELIXIRJOBS]: { question: 'Q-168', removeIn: '0.13.0' },
  // Spec 10055: its feed is gone (404); its MCP replacement is for personal use only.
  [Site.LARAJOBS]: { question: 'Q-169', removeIn: '0.13.0' },
});

export const RETIRED_SOURCES: readonly Site[] = Object.freeze(Object.keys(RETIREMENTS) as Site[]);

let activeRetirements: Retirements = RETIREMENTS;

/**
 * Test seam (Spec 10049): the functions below read `retirements` instead of
 * {@link RETIREMENTS}; no argument restores it. Production never calls this.
 * Exported from the package only so `apps/api` tests reach the same module.
 *
 * @internal
 */
export function setRetirementsForTesting(retirements?: Retirements): void {
  activeRetirements = retirements ?? RETIREMENTS;
}

/** The site's retirement, or `undefined` when it is not retired. */
export function retirementOf(site: string): Retirement | undefined {
  return Object.prototype.hasOwnProperty.call(activeRetirements, site)
    ? activeRetirements[site as Site]
    : undefined;
}

export function isRetiredSource(site: string): boolean {
  return retirementOf(site) !== undefined;
}

/** The `detail` of a retired source's `not_registered` row: `retired (<question>)`. */
export function retiredDetail(site: string): string | undefined {
  const retirement = retirementOf(site);
  return retirement ? `retired (${retirement.question})` : undefined;
}

const DISABLED_SOURCE_DETAIL = `disabled by ${DISABLED_SOURCES_ENV_VAR}`;
const UNREGISTERED_SOURCE_DETAIL = 'not registered';

/** Every `detail` {@link notRegisteredDetail} can return, besides a retired source's. */
const NAMED_UNREGISTERED_DETAILS: ReadonlySet<string> = new Set([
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
  if (row.reason !== 'not_registered' || row.detail == null) return false;
  if (NAMED_UNREGISTERED_DETAILS.has(row.detail)) return true;
  return Object.keys(activeRetirements).some((site) => retiredDetail(site) === row.detail);
}
