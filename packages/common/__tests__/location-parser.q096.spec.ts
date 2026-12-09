import { parseLocationText } from '../src/utils/location-parser';

/**
 * Spec 10046 (plan 11 C2, Q-096) — a " - X" tail that is a US state or a
 * region-table name is read as ", X"; a US ZIP after a state goes to `postalCode`.
 */
const loc = (text: string) => parseLocationText(text).location;

describe('location parser — Q-096 (Spec 10046)', () => {
  it('reads "Austin - TX" as city Austin, state TX', () => {
    expect(loc('Austin - TX')).toEqual(expect.objectContaining({ city: 'Austin', state: 'TX' }));
    expect(loc('Austin - TX')?.name).toBeUndefined();
  });

  it('reads a full state name after the dash', () => {
    expect(loc('Austin - Texas')).toEqual(expect.objectContaining({ city: 'Austin', state: 'TX' }));
  });

  it('reads "Pune - Maharashtra" as city Pune, state Maharashtra', () => {
    expect(loc('Pune - Maharashtra')).toEqual(expect.objectContaining({ city: 'Pune', state: 'Maharashtra' }));
    expect(loc('Pune - Maharashtra')?.name).toBeUndefined();
  });

  it('puts the ZIP of "New York, NY 10001" in postalCode, not name', () => {
    const l = loc('New York, NY 10001');
    expect(l).toEqual(expect.objectContaining({ city: 'New York', state: 'NY', postalCode: '10001' }));
    expect(l?.name).toBeUndefined();
  });

  it('keeps a ZIP+4 and a following country', () => {
    expect(loc('Boston, MA 02110-1234')).toEqual(expect.objectContaining({ city: 'Boston', state: 'MA', postalCode: '02110-1234' }));
    expect(loc('Austin, TX 78701, United States')).toEqual(
      expect.objectContaining({ city: 'Austin', state: 'TX', postalCode: '78701', country: 'United States' }),
    );
  });

  it.each(['London - Hybrid', 'Austin - Remote'])('gives "%s" no state', (text) => {
    expect(loc(text)?.state).toBeUndefined();
  });

  it('keeps the country reading of a code that is also a country (unchanged)', () => {
    expect(loc('Toronto - CA')).toEqual(expect.objectContaining({ city: 'Toronto', country: 'Canada' }));
    expect(loc('Pune - IN')).toEqual(expect.objectContaining({ city: 'Pune', country: 'India' }));
  });

  it.each([
    ['Austin, TX - Central', 'Austin', 'TX', 'Central'],
    ['Kansas City, MO - Kansas', 'Kansas City', 'MO', 'Kansas'],
    ['Arlington, VA - Washington', 'Arlington', 'VA', 'Washington'],
  ])('keeps "%s" as city, state and site name (review finding)', (text, city, state, name) => {
    expect(loc(text)).toEqual(expect.objectContaining({ city, state, name }));
  });

  it.each([
    'Mitte - Berlin', 'Gurgaon - Delhi', 'Sales - Dubai', 'Office - Hamburg',
    'Centro - Bogotá', 'Palermo - Buenos Aires', 'Office - Jakarta', 'Sales - Abu Dhabi',
  ])(
    'does not read a region that is also a city after a dash as a state: %s (release review)',
    (text) => {
      expect(loc(text)).toEqual(
        expect.objectContaining({ state: undefined, name: text.split(' - ')[1] }),
      );
    },
  );

  it('does not read a district word after a dash as a state', () => {
    expect(loc('Building 5 - Central')?.state).toBeUndefined();
    expect(loc('Office - Haifa')?.state).toBeUndefined();
  });

  it('keeps a site name after the dash that is not a place', () => {
    expect(loc('Chicago, IL - Atlas')).toEqual(expect.objectContaining({ city: 'Chicago', state: 'IL', name: 'Atlas' }));
  });

  it('leaves Q-096\'s other two cases as they are today', () => {
    expect(loc('Remote - US')).toEqual(expect.objectContaining({ country: 'United States', text: 'US' }));
    expect(loc('United States (Remote)')).toEqual(expect.objectContaining({ country: 'United States' }));
    expect(loc('United States (Remote)')?.text).toBeUndefined();
  });
});
