import 'reflect-metadata';
import { collectListings, getApolloData, mapListing } from '../src/wellfound.parser';
import { loadJsonFixture } from './fixtures/builders';

/**
 * Spec 10046 (plan 11 C1) — a remote listing's `acceptedRemoteLocationNames`
 * join its `locations`, so a remote job carries the countries it is open to.
 * Over the 22 recorded listings of the three 2026-12-07 fixtures.
 */
const FIXTURES = ['jobs-feed.2026-12-07.json', 'role-location.p1.2026-12-07.json', 'role-remote.p2.2026-12-07.json'];

function countriesById(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const file of FIXTURES) {
    for (const pair of collectListings(getApolloData(loadJsonFixture(file)))) {
      const job = mapListing(pair);
      if (!job) continue;
      const countries = (job.locations ?? []).map((l) => l.country).filter((c): c is string => typeof c === 'string');
      out.set(String(pair.listing.id), [...new Set(countries)]);
    }
  }
  return out;
}

/** Before Spec 10046 only 5243570, whose location names were "United States", had a country. */
const GAIN_US = ['5243535', '5243388', '5233930', '5139920', '5137780'];

describe('wellfound — remote locations (Spec 10046)', () => {
  const countries = countriesById();

  it('maps all 22 recorded listings', () => {
    expect(countries.size).toBe(22);
  });

  it.each(GAIN_US)('remote listing %s gains the United States', (id) => {
    expect(countries.get(id)).toEqual(['United States']);
  });

  it('keeps every accepted country, Vietnam included', () => {
    expect(countries.get('5201153')).toEqual(['United States', 'Vietnam']);
  });

  it('adds no entry for a region name that gives neither a country nor a state', () => {
    for (const file of FIXTURES) {
      for (const pair of collectListings(getApolloData(loadJsonFixture(file)))) {
        if (String(pair.listing.id) !== '5201153') continue;
        const cities = (mapListing(pair)?.locations ?? []).map((l) => l.city);
        expect(cities).not.toContain('Eastern Europe');
      }
    }
  });

  it('keeps the listing that already had the United States', () => {
    expect(countries.get('5243570')).toEqual(['United States']);
  });

  it('gives a state-only accepted name no country (the 2 of 9 that gain none)', () => {
    expect(countries.get('5189850')).toEqual([]);
    expect(countries.get('5173580')).toEqual([]);
  });

  it('adds nothing to an on-site listing', () => {
    const onsite = ['3429086', '5243469', '5243434', '3272257', '4766659', '4901966', '5150992', '5150990', '5150994', '4923860', '4240814', '4239846', '4240806'];
    for (const id of onsite) expect(countries.get(id)).toEqual([]);
  });

  it('keeps the primary location from the location names', () => {
    for (const file of FIXTURES) {
      for (const pair of collectListings(getApolloData(loadJsonFixture(file)))) {
        if (String(pair.listing.id) !== '5243535') continue;
        expect(mapListing(pair)?.location).toEqual(expect.objectContaining({ city: 'Austin' }));
      }
    }
  });
});
