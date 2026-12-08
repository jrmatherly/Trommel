import { toExpiresAt } from '../src/converters/expires-at';

/** Spec 10025 §2.2 — one converter for every source's expiry or closing date. */
describe('toExpiresAt (Spec 10025)', () => {
  it('converts a zoned date-time to a Z instant', () => {
    expect(toExpiresAt('2026-10-24T08:00:00+06:00')).toBe('2026-10-24T02:00:00.000Z');
    expect(toExpiresAt('2026-10-24T08:00:00-0530')).toBe('2026-10-24T13:30:00.000Z');
    expect(toExpiresAt('2026-10-24T08:00:00.250Z')).toBe('2026-10-24T08:00:00.250Z');
  });

  it('reads a date-time without a zone as UTC', () => {
    expect(toExpiresAt('2026-10-24T08:00:00')).toBe('2026-10-24T08:00:00.000Z');
    expect(toExpiresAt('2026-10-24 17:30')).toBe('2026-10-24T17:30:00.000Z');
  });

  it('accepts a lowercase t between date and time (review m4)', () => {
    expect(toExpiresAt('2026-10-24t08:00:00z')).toBe('2026-10-24T08:00:00.000Z');
    expect(toExpiresAt('2026-10-24t08:00:00+06:00')).toBe('2026-10-24T02:00:00.000Z');
  });

  it('keeps a deadline in 8999 but leaves a year from 9000 on unset (review m3)', () => {
    expect(toExpiresAt('8999-12-31')).toBe('8999-12-31T23:59:59.999Z');
    expect(toExpiresAt(Date.UTC(9000, 0, 1) - 1)).toBe('8999-12-31T23:59:59.999Z');
  });

  it('ends a date-only value at 23:59:59.999Z, late rather than early', () => {
    expect(toExpiresAt('2026-10-24')).toBe('2026-10-24T23:59:59.999Z');
    expect(toExpiresAt(' 2026-10-24 ')).toBe('2026-10-24T23:59:59.999Z');
  });

  it('with dateOnly, keeps only the day as written and ends it', () => {
    expect(toExpiresAt('2026-10-24T00:00:00Z', { dateOnly: true })).toBe('2026-10-24T23:59:59.999Z');
    expect(toExpiresAt('2026-10-24T23:00:00-05:00', { dateOnly: true })).toBe('2026-10-24T23:59:59.999Z');
    expect(toExpiresAt(1801869014, { dateOnly: true })).toBe('2027-02-05T23:59:59.999Z');
  });

  it('reads a number as epoch seconds below 1e11, else milliseconds', () => {
    expect(toExpiresAt(1801869014)).toBe('2027-02-05T23:10:14.000Z');
    expect(toExpiresAt(1801869014123)).toBe('2027-02-05T23:10:14.123Z');
  });

  it.each([
    [null],
    [undefined],
    [''],
    ['   '],
    ['Oct 24, 2026'],
    ['1801869014'],
    [new Date('2026-10-24T00:00:00Z')],
    [Number.NaN],
    [Number.POSITIVE_INFINITY],
    [-1],
    [0],
    [9e15],
    [8.64e15],
    [Date.UTC(9000, 0, 1)],
    ['9999-12-31'],
    ['9999-12-31T23:59:59Z'],
    ['9000-01-01T00:00:00Z'],
    ['2026-02-30'],
    ['2026-10-24T25:00:00Z'],
    ['2026-10-24T08:00:00+25:00'],
    ['1999-12-31'],
    [{ expiryDate: 1801869014 }],
    [true],
  ])('leaves %p unset', (value) => {
    expect(toExpiresAt(value)).toBeUndefined();
  });
});
