import { proposeMarket } from '../propose-source-markets';

/**
 * Spec 10033 §2.1 — the proposal rule. The script only reports: three to six
 * recorded jobs misplace multinationals, so nothing is tagged from it.
 */
describe('proposeMarket (Spec 10033)', () => {
  it('calls fewer than three jobs with a country too few to judge', () => {
    expect(proposeMarket(['United States', 'United States'])).toEqual({ kind: 'few', countries: ['United States'], jobs: 2 });
    expect(proposeMarket([])).toEqual({ kind: 'few', countries: [], jobs: 0 });
  });

  it('sorts the rest by whether the US is among the countries', () => {
    expect(proposeMarket(['United States', 'United States', 'United States']).kind).toBe('us-only');
    expect(proposeMarket(['Canada', 'United States', 'Canada']).kind).toBe('us-and-others');
    expect(proposeMarket(['India', 'India', 'India', 'India']).kind).toBe('one-non-us');
    expect(proposeMarket(['Mexico', 'Ireland', 'Costa Rica']).kind).toBe('several-non-us');
  });

  it('lists each country once, most frequent first', () => {
    expect(proposeMarket(['Ireland', 'Mexico', 'Mexico', 'Costa Rica']).countries).toEqual(['Mexico', 'Ireland', 'Costa Rica']);
  });
});
