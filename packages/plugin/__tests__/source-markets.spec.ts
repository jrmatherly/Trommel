import { Country, Site } from '@ever-jobs/models';
import {
  isNamedUnregisteredRow,
  isOutsideMarkets,
  MARKETS_ENV_VAR,
  notRegisteredDetail,
  OUTSIDE_MARKETS_DETAIL,
  parseMarkets,
  readMarkets,
  searchesOutsideMarkets,
  setRetirementsForTesting,
  sourceMarket,
} from '../src';

/** Spec 10032 — `EVER_JOBS_MARKETS` and the market tags. */
describe('parseMarkets (Spec 10032)', () => {
  it.each([
    ['US', ['US']],
    ['us, ca', ['US', 'CA']],
    [' gb ,  de ', ['GB', 'DE']],
  ])('reads %j as ISO codes', (raw, codes) => {
    expect(parseMarkets(raw)).toEqual({ markets: new Set(codes), unknown: [] });
  });

  it.each([undefined, '', '  ', ' , '])('reads %j as every market (null)', (raw) => {
    expect(parseMarkets(raw).markets).toBeNull();
  });

  it('reports a code that is not an ISO alpha-2 code', () => {
    expect(parseMarkets('US, USA, United States, XX')).toEqual({
      markets: new Set(['US']),
      unknown: ['USA', 'UNITED STATES', 'XX'],
    });
  });

  it('reads the environment variable', () => {
    expect(readMarkets({ [MARKETS_ENV_VAR]: 'us' })).toEqual(new Set(['US']));
    expect(readMarkets({})).toBeNull();
  });
});

describe('market tags (Spec 10032)', () => {
  const US = new Set(['US']);

  it('leaves out a board whose countries miss the markets', () => {
    expect(sourceMarket(Site.ARBEITSAGENTUR)).toEqual({ kind: 'countries', countries: ['DE'] });
    expect(isOutsideMarkets(Site.ARBEITSAGENTUR, US)).toBe(true);
    expect(isOutsideMarkets(Site.ARBEITSAGENTUR, new Set(['DE']))).toBe(false);
    expect(isOutsideMarkets(Site.CANADAJOBBANK, US)).toBe(true);
  });

  it('keeps a US board and ziprecruiter (US and Canada) under US or CA', () => {
    expect(isOutsideMarkets(Site.DICE, US)).toBe(false);
    expect(isOutsideMarkets(Site.ZIP_RECRUITER, new Set(['CA']))).toBe(false);
    expect(isOutsideMarkets(Site.DICE, new Set(['GB']))).toBe(true);
  });

  it('keeps every board when no markets are set', () => {
    expect(isOutsideMarkets(Site.ARBEITSAGENTUR, null)).toBe(false);
  });

  it('counts an untagged board as global', () => {
    expect(sourceMarket(Site.ACOG)).toEqual({ kind: 'global' });
    expect(isOutsideMarkets(Site.ACOG, US)).toBe(false);
  });

  it('never leaves out a request-country board at discovery', () => {
    expect(isOutsideMarkets(Site.INDEED, new Set(['GB']))).toBe(false);
  });

  it.each([
    [Site.INDEED, Country.USA, 'US', false],
    [Site.INDEED, Country.UK, 'US', true],
    [Site.INDEED, Country.US_CANADA, 'US', false],
    [Site.INDEED, Country.US_CANADA, 'CA', true],
    [Site.INDEED, Country.WORLDWIDE, 'US', false],
    [Site.GLASSDOOR, Country.UK, 'US', true],
    [Site.GLASSDOOR, Country.VIETNAM, 'US', false],
    [Site.GLASSDOOR, Country.US_CANADA, 'US', true],
    [Site.GLASSDOOR, Country.US_CANADA, 'CA', true],
    [Site.ADZUNA, Country.JAPAN, 'GB', true],
    [Site.ADZUNA, Country.JAPAN, 'US', false],
    [Site.ADZUNA, Country.UK, 'GB', false],
    [Site.CAREERJET, Country.JAPAN, 'JP', false],
    [Site.CAREERJET, Country.VIETNAM, 'US', false],
  ])('%s searching %s under %s: outside %s', (site, country, market, outside) => {
    expect(searchesOutsideMarkets(site, country, new Set([market]))).toBe(outside);
  });

  it('never leaves out a request-country board when no markets are set, nor any other kind per request', () => {
    expect(searchesOutsideMarkets(Site.GLASSDOOR, Country.US_CANADA, null)).toBe(false);
    expect(searchesOutsideMarkets(Site.DICE, Country.UK, US)).toBe(false);
  });
});

describe('notRegisteredDetail with markets (Spec 10032)', () => {
  it('names a board outside the markets, after retired and disabled', () => {
    expect(notRegisteredDetail(Site.ARBEITSAGENTUR, { [MARKETS_ENV_VAR]: 'US' })).toBe(OUTSIDE_MARKETS_DETAIL);
    expect(OUTSIDE_MARKETS_DETAIL).toBe('outside EVER_JOBS_MARKETS');
    expect(
      notRegisteredDetail(Site.ARBEITSAGENTUR, {
        [MARKETS_ENV_VAR]: 'US',
        EVER_JOBS_DISABLED_SOURCES: 'arbeitsagentur',
      }),
    ).toBe('disabled by EVER_JOBS_DISABLED_SOURCES');
    expect(notRegisteredDetail(Site.ARBEITSAGENTUR, {})).toBe('not registered');
  });

  it('names a retired board retired, outside the markets or not (Spec 10049 fixture)', () => {
    setRetirementsForTesting({ [Site.ARBEITSAGENTUR]: { question: 'Q-999', removeIn: '99.0.0' } });
    try {
      expect(notRegisteredDetail(Site.ARBEITSAGENTUR, { [MARKETS_ENV_VAR]: 'US' })).toBe('retired (Q-999)');
    } finally {
      setRetirementsForTesting();
    }
  });

  it('keeps the row out of the sources that ran', () => {
    expect(isNamedUnregisteredRow({ reason: 'not_registered', detail: OUTSIDE_MARKETS_DETAIL })).toBe(true);
  });
});

describe('regional market tags (Spec 10033)', () => {
  it.each([
    [Site.BAYT, 'AE'], [Site.BDJOBS, 'BD'], [Site.BERLINSTARTUPJOBS, 'DE'], [Site.DJINNI, 'UA'],
    [Site.DUUNITORI, 'FI'], [Site.EUROJOBS, 'DE'], [Site.GERMANTECHJOBS, 'DE'], [Site.GETONBOARD, 'CL'],
    [Site.GUARDIANJOBS, 'GB'], [Site.HABRCAREER, 'RU'], [Site.HASJOB, 'IN'], [Site.HEADHUNTER, 'RU'],
    [Site.INFOJOBS, 'ES'], [Site.INTERNSHALA, 'IN'], [Site.JOBINDEX, 'DK'], [Site.JOBSCH, 'CH'],
    [Site.JOBSDB, 'HK'], [Site.JOBSINJAPAN, 'JP'], [Site.JOBSTREET, 'MY'], [Site.MYCAREERSFUTURE, 'SG'],
    [Site.NOFLUFFJOBS, 'PL'], [Site.SOLIDJOBS, 'PL'], [Site.STEPSTONE, 'DE'], [Site.SWISSDEVJOBS, 'CH'],
  ])('%s is outside US and inside %s', (site, home) => {
    expect(isOutsideMarkets(site, new Set(['US']))).toBe(true);
    expect(isOutsideMarkets(site, new Set([home]))).toBe(false);
  });
});

describe("bayt's international fallback (Spec 10037)", () => {
  it.each(['JO', 'LB', 'DZ', 'TN', 'IQ', 'PS', 'LY', 'SD', 'SY', 'YE'])(
    'bayt runs for a %s deployment, whose requests fall back to /en/international/',
    (code) => {
      expect(isOutsideMarkets(Site.BAYT, new Set([code]))).toBe(false);
    },
  );
});

describe("Jooble's market (Spec 10041)", () => {
  it('is a US board: the key comes from jooble.org, which serves only US jobs', () => {
    expect(isOutsideMarkets(Site.JOOBLE, new Set(['US']))).toBe(false);
    expect(isOutsideMarkets(Site.JOOBLE, new Set(['DE']))).toBe(true);
  });
});

describe('the SOURCE_MARKETS table (Spec 10041)', () => {
  it('tags no site twice: the later key would silently win, and computed keys escape the type check', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const text: string = require('fs').readFileSync(require('path').join(__dirname, '../src/config/source-markets.ts'), 'utf8');
    const table = text.slice(text.indexOf('export const SOURCE_MARKETS'), text.indexOf('\n});', text.indexOf('export const SOURCE_MARKETS')));
    const keys = [...table.matchAll(/^\s*\[Site\.([A-Z0-9_]+)\]\s*:/gm)].map((m) => m[1]);
    expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
  });
});
