import { COUNTRY_CONFIG, COUNTRY_ISO2, Country, getIndeedDomain } from '@ever-jobs/models';
import { ADZUNA_SERVED_COUNTRIES, CAREERJET_SERVED_COUNTRIES } from '@ever-jobs/plugin';

import { assertEnv } from '../env-check';
import configuration from '../configuration';
import { HealthController } from '../../health/health.controller';
import { COUNTRY_TO_ADZUNA } from '../../../../../packages/plugins/source-adzuna/src/adzuna.constants';
import { COUNTRY_TO_LOCALE } from '../../../../../packages/plugins/source-careerjet/src/careerjet.constants';

/** Spec 10032 — `EVER_JOBS_MARKETS` at boot, in the config, on `/health`. */
describe('EVER_JOBS_MARKETS (Spec 10032)', () => {
  const saved = process.env.EVER_JOBS_MARKETS;
  afterEach(() => {
    if (saved === undefined) delete process.env.EVER_JOBS_MARKETS;
    else process.env.EVER_JOBS_MARKETS = saved;
  });

  it.each(['US', 'us, ca', '', '  '])('boots with %j', (value) => {
    expect(() => assertEnv({ EVER_JOBS_MARKETS: value })).not.toThrow();
  });

  it.each(['USA', 'United States', 'US,XX'])('stops the boot on %j', (value) => {
    expect(() => assertEnv({ EVER_JOBS_MARKETS: value })).toThrow('EVER_JOBS_MARKETS');
  });

  it('exposes the markets in the config, null when unset', () => {
    process.env.EVER_JOBS_MARKETS = 'us, ca';
    expect(configuration().markets).toEqual(['CA', 'US']);
    // Sorted, so the search cache key does not depend on the order the setting lists them.
    process.env.EVER_JOBS_MARKETS = 'ca,us';
    expect(configuration().markets).toEqual(['CA', 'US']);
    delete process.env.EVER_JOBS_MARKETS;
    expect(configuration().markets).toBeNull();
  });

  it('shows the markets on GET /health', () => {
    const config = { get: (key: string, def?: unknown) => (key === 'markets' ? ['US'] : def) };
    expect(new HealthController(config as never).health().markets).toEqual(['US']);
    const unset = { get: (_key: string, def?: unknown) => def };
    expect(new HealthController(unset as never).health().markets).toBeNull();
  });
});

describe('market tags agree with the plugins (Spec 10032 drift check)', () => {
  it('lists the countries adzuna serves', () => {
    expect([...ADZUNA_SERVED_COUNTRIES].sort()).toEqual(Object.keys(COUNTRY_TO_ADZUNA).sort());
  });

  it('lists the countries careerjet serves', () => {
    expect([...CAREERJET_SERVED_COUNTRIES].sort()).toEqual(Object.keys(COUNTRY_TO_LOCALE).sort());
  });

  it('maps every country to the ISO code indeed uses for it', () => {
    for (const country of Object.values(Country)) {
      const { subdomain, apiCountryCode } = getIndeedDomain(country);
      if (subdomain === 'www') continue;
      expect([country, COUNTRY_ISO2[country]]).toEqual([country, apiCountryCode]);
    }
    expect(Object.keys(COUNTRY_ISO2).sort()).toEqual(Object.keys(COUNTRY_CONFIG).sort());
  });
});
