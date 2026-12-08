/**
 * Spec 10032 — the countries each source board serves, and
 * `EVER_JOBS_MARKETS`, the countries a deployment serves.
 *
 * With markets set, a board whose countries are all outside them is not
 * registered (discovery), and a board that follows the request's country is
 * left out of a request that would make it search outside them (the search
 * selection). A board with no tag counts as global. Tags come from the
 * 2026-12-08 board research (plan 10 decision M6) and, for the regional
 * boards, their plugin code (Spec 10033). Company boards are not tagged:
 * their recorded jobs are too few to place a multinational (Spec 10033).
 */
import { ISO_ALPHA2_TO_ALPHA3 } from '@ever-jobs/common';
import { COUNTRY_CONFIG, COUNTRY_ISO2, Country, getIndeedDomain, Iso2, Site } from '@ever-jobs/models';

export const MARKETS_ENV_VAR = 'EVER_JOBS_MARKETS';

/** The `detail` of a named board's `not_registered` row when it is outside the markets. */
export const OUTSIDE_MARKETS_DETAIL = `outside ${MARKETS_ENV_VAR}`;

export type SourceMarket =
  | { kind: 'countries'; countries: readonly [Iso2, ...Iso2[]] }
  | { kind: 'global' }
  /** The country the board searches for a request's `country`, after its own fallback; `null` when it refuses it. */
  | { kind: 'request-country'; searchedCountry: (country: Country) => Iso2 | null };

const GLOBAL: SourceMarket = { kind: 'global' };
const countries = (...codes: [Iso2, ...Iso2[]]): SourceMarket => ({ kind: 'countries', countries: codes });
const US = countries('US');

/** `COUNTRY_TO_ADZUNA`'s keys (`source-adzuna`); a test checks they agree. Anything else searches `us`. */
export const ADZUNA_SERVED_COUNTRIES: ReadonlySet<Country> = new Set([
  Country.UK, Country.USA, Country.AUSTRALIA, Country.CANADA, Country.GERMANY, Country.FRANCE,
  Country.INDIA, Country.POLAND, Country.BRAZIL, Country.AUSTRIA, Country.NEWZEALAND, Country.SOUTHAFRICA,
]);

/** `COUNTRY_TO_LOCALE`'s keys (`source-careerjet`); a test checks they agree. Anything else searches `en_US`. */
export const CAREERJET_SERVED_COUNTRIES: ReadonlySet<Country> = new Set([
  Country.USA, Country.UK, Country.AUSTRALIA, Country.CANADA, Country.GERMANY, Country.FRANCE, Country.SPAIN,
  Country.ITALY, Country.NETHERLANDS, Country.BRAZIL, Country.INDIA, Country.JAPAN, Country.SOUTHKOREA,
  Country.CHINA, Country.MEXICO, Country.POLAND, Country.SWEDEN, Country.NORWAY, Country.DENMARK,
  Country.FINLAND, Country.IRELAND, Country.NEWZEALAND, Country.SOUTHAFRICA, Country.SINGAPORE,
  Country.AUSTRIA, Country.SWITZERLAND, Country.BELGIUM, Country.PORTUGAL,
]);

const servedOrUs = (served: ReadonlySet<Country>) => (country: Country): Iso2 | null =>
  served.has(country) ? COUNTRY_ISO2[country] : 'US';

export const SOURCE_MARKETS: Readonly<Partial<Record<Site, SourceMarket>>> = Object.freeze({
  // Non-US only.
  [Site.REED]: countries('GB'),
  [Site.JOBSACUK]: countries('GB'),
  [Site.ARBEITSAGENTUR]: countries('DE'),
  [Site.FRANCETRAVAIL]: countries('FR'),
  [Site.JOBTECHDEV]: countries('SE'),
  [Site.NAVJOBS]: countries('NO'),
  [Site.CANADAJOBBANK]: countries('CA'),
  // "Europe's Tech Talent Platform", mainly Portugal (medium confidence).
  [Site.LANDINGJOBS]: countries('PT'),
  // Jobs in Germany (medium confidence: the API carries no country).
  [Site.ARBEITNOW]: countries('DE'),

  // Regional boards (Spec 10033), each from its plugin's host and the country it searches.
  // Plus the countries /en/international/ lists, where any other request country falls back
  // (`BAYT_EXTRA_COUNTRIES` in source-bayt, Spec 10037).
  [Site.BAYT]: countries('AE', 'SA', 'QA', 'KW', 'BH', 'OM', 'EG', 'MA', 'JO', 'LB', 'DZ', 'TN', 'IQ', 'PS', 'LY', 'SD', 'SY', 'YE'),
  [Site.BDJOBS]: countries('BD'),
  [Site.BERLINSTARTUPJOBS]: countries('DE'),
  [Site.DJINNI]: countries('UA'),
  [Site.DUUNITORI]: countries('FI'),
  [Site.EUROJOBS]: countries('AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'GB', 'CH', 'NO', 'IS'),
  [Site.GERMANTECHJOBS]: countries('DE'),
  [Site.GETONBOARD]: countries('CL', 'CO', 'MX', 'PE', 'AR', 'BR', 'UY', 'EC'),
  [Site.GUARDIANJOBS]: countries('GB'),
  [Site.HABRCAREER]: countries('RU'),
  [Site.HASJOB]: countries('IN'),
  [Site.HEADHUNTER]: countries('RU', 'BY', 'KZ', 'UZ'),
  [Site.INFOJOBS]: countries('ES'),
  [Site.INTERNSHALA]: countries('IN'),
  [Site.JOBINDEX]: countries('DK'),
  [Site.JOBSCH]: countries('CH'),
  [Site.JOBSDB]: countries('SG', 'HK', 'TH'),
  [Site.JOBSINJAPAN]: countries('JP'),
  [Site.JOBSTREET]: countries('MY'),
  [Site.MYCAREERSFUTURE]: countries('SG'),
  [Site.NOFLUFFJOBS]: countries('PL'),
  [Site.SOLIDJOBS]: countries('PL'),
  // Always www.stepstone.de (stepstone.service.ts: multi-country is a TODO).
  [Site.STEPSTONE]: countries('DE'),
  [Site.SWISSDEVJOBS]: countries('CH'),

  // US.
  [Site.MONSTER]: US,
  [Site.DICE]: US,
  [Site.CAREERONESTOP]: US,
  [Site.USAJOBS]: US,
  [Site.SNAGAJOB]: US,
  [Site.CAREERBUILDER]: US,
  [Site.SIMPLYHIRED]: US,
  [Site.TALROO]: US,
  [Site.VIRTUALVOCATIONS]: US,
  [Site.BUILTIN]: US,
  [Site.SIMPLIFYJOBS]: US,
  [Site.ACADEMICCAREERS]: US,
  [Site.HIGHEREDJOBS]: US,
  [Site.ECOJOBS]: US,
  [Site.CONSERVATIONJOBS]: US,
  [Site.TECHCAREERS]: US,
  // The API key fixes the country, and production's key is from jooble.org, the US site (Spec 10041).
  [Site.JOOBLE]: US,
  [Site.ZIP_RECRUITER]: countries('US', 'CA'),

  // The country the request names, after each board's own fallback.
  [Site.INDEED]: {
    kind: 'request-country',
    // The bare `www` subdomain (US_CANADA, WORLDWIDE) is the US site.
    searchedCountry: (country) => {
      const { subdomain, apiCountryCode } = getIndeedDomain(country);
      return subdomain === 'www' ? 'US' : apiCountryCode;
    },
  },
  [Site.GLASSDOOR]: {
    kind: 'request-country',
    // No Glassdoor domain: the plugin answers bad_input. `glassdoor.com` is the US site.
    searchedCountry: (country) => {
      const domain = COUNTRY_CONFIG[country].glassdoor;
      if (!domain) return null;
      return domain === 'com' ? 'US' : COUNTRY_ISO2[country];
    },
  },
  [Site.ADZUNA]: { kind: 'request-country', searchedCountry: servedOrUs(ADZUNA_SERVED_COUNTRIES) },
  [Site.CAREERJET]: { kind: 'request-country', searchedCountry: servedOrUs(CAREERJET_SERVED_COUNTRIES) },

  // Global: jobs anywhere, each job's own country (where it sends one) says where.
  [Site.LINKEDIN]: GLOBAL,
  [Site.GOOGLE]: GLOBAL,
  [Site.EXA]: GLOBAL,
  [Site.JOBDATAAPI]: GLOBAL,
  [Site.THEMUSE]: GLOBAL,
  [Site.JSONLD]: GLOBAL,
  [Site.UPWORK]: GLOBAL,
  // A job's country is the client's, not where the work is done.
  [Site.FREELANCERCOM]: GLOBAL,
  [Site.HIMALAYAS]: GLOBAL,
  [Site.FOURDAYWEEK]: GLOBAL,
  [Site.JOBICY]: GLOBAL,
  [Site.NODESK]: GLOBAL,
  [Site.REMOTIVE]: GLOBAL,
  [Site.REMOTEOK]: GLOBAL,
  [Site.WEWORKREMOTELY]: GLOBAL,
  [Site.WORKINGNOMADS]: GLOBAL,
  [Site.JOBSPRESSO]: GLOBAL,
  [Site.REALWORKFROMANYWHERE]: GLOBAL,
  [Site.REMOTEFIRSTJOBS]: GLOBAL,
  [Site.WELLFOUND]: GLOBAL,
  [Site.JOBSBYLEVEL]: GLOBAL,
  [Site.RELIEFWEB]: GLOBAL,
  [Site.WEB3CAREER]: GLOBAL,
  [Site.STARTUPJOBS]: GLOBAL,
  // Undetermined (2026-12-08 research): global until shown otherwise.
  [Site.UNDPJOBS]: GLOBAL,
  [Site.DEVITJOBS]: GLOBAL,
  [Site.GREENJOBSBOARD]: GLOBAL,
  [Site.IOSDEVJOBS]: GLOBAL,
});

export function sourceMarket(site: string): SourceMarket {
  return SOURCE_MARKETS[site as Site] ?? GLOBAL;
}

/**
 * The markets named by `rawValue`, sorted so the search cache key does not depend on their order:
 * `null` (every board) when unset or blank; codes that are not ISO alpha-2 go to `unknown`.
 */
export function parseMarkets(rawValue: string | undefined): {
  markets: ReadonlySet<Iso2> | null;
  unknown: string[];
} {
  const codes = (rawValue ?? '')
    .split(',')
    .map((entry) => entry.trim().toUpperCase())
    .filter((entry) => entry.length > 0);
  const known = codes.filter((code) => code in ISO_ALPHA2_TO_ALPHA3).sort();
  const unknown = codes.filter((code) => !(code in ISO_ALPHA2_TO_ALPHA3));
  return { markets: known.length > 0 ? new Set(known) : null, unknown };
}

export function readMarkets(env: NodeJS.ProcessEnv = process.env): ReadonlySet<Iso2> | null {
  return parseMarkets(env[MARKETS_ENV_VAR]).markets;
}

/** Discovery: a `countries` board none of whose countries is in the markets. */
export function isOutsideMarkets(site: string, markets: ReadonlySet<Iso2> | null): boolean {
  if (!markets) return false;
  const market = sourceMarket(site);
  return market.kind === 'countries' && !market.countries.some((code) => markets.has(code));
}

/** Per request: a `request-country` board that would search outside the markets, or refuses the country. */
export function searchesOutsideMarkets(
  site: string,
  country: Country,
  markets: ReadonlySet<Iso2> | null,
): boolean {
  if (!markets) return false;
  const market = sourceMarket(site);
  if (market.kind !== 'request-country') return false;
  const searched = market.searchedCountry(country);
  return searched === null || !markets.has(searched);
}
