import { parseCalendarDay } from '../src/converters/calendar-day';

/**
 * Spec 10025 review (M1, M2): closing dates are read from the text alone, so the
 * host's time zone cannot move the day, and slash dates are day first.
 */
describe('parseCalendarDay', () => {
  it.each([
    ['2027-06-07', '2027-06-07'],
    ['2027-06-07T10:00:00Z', '2027-06-07'],
    ['05/01/2027', '2027-01-05'],
    ['5/1/27', '2027-01-05'],
    ['31/01/2027 23:59', '2027-01-31'],
    ['7th Jun 2027', '2027-06-07'],
    ['15 January 2027', '2027-01-15'],
    ['15th JANUARY 2027', '2027-01-15'],
    ['Friday 1st Sept 2027', '2027-09-01'],
    ['22nd sep. 2027', '2027-09-22'],
    ['June 7, 2027', '2027-06-07'],
    ['Dec 3rd 2027', '2027-12-03'],
    ['29 February 2028', '2028-02-29'],
  ])('reads %p as %p', (text, expected) => {
    expect(parseCalendarDay(text)).toBe(expected);
  });

  it.each([
    [null],
    [undefined],
    [''],
    ['As soon as possible'],
    ['31/02/2027'],
    ['13/13/2027'],
    ['2027-02-30'],
    ['29 February 2027'],
    ['31st Juneuary 2027'],
    ['June 2027'],
    ['1801869014'],
  ])('gives null for %p', (text) => {
    expect(parseCalendarDay(text)).toBeNull();
  });
});
