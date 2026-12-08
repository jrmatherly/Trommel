/**
 * A written calendar date as `YYYY-MM-DD`, read from the text alone (Spec 10025
 * review): never through `new Date(text)`, whose result depends on the host's
 * time zone and reads `05/01/2027` month first.
 */

const MONTHS: Readonly<Record<string, number>> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const ISO_RE = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/;
const SLASH_RE = /\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/;
const DAY_MONTH_RE = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\.?,?\s+(\d{4})\b/;
const MONTH_DAY_RE = /\b([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/;

function format(year: number, month: number | undefined, day: number): string | null {
  if (month === undefined) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * The first date found in `text`, tried in this order:
 * - `YYYY-MM-DD`;
 * - `DD/MM/YYYY` or `DD/MM/YY` (day first, as UK boards write it; `YY` is `20YY`);
 * - `D[st|nd|rd|th] Month YYYY` (`7th Jun 2027`, `Friday 15 January 2027`);
 * - `Month D[st|nd|rd|th], YYYY` (`June 7, 2027`).
 * Month names are English, full or three letters (and `Sept`), any case.
 * An impossible day (`31/02/2027`) or an unknown month gives `null`; so does
 * anything else. Never throws.
 */
export function parseCalendarDay(text: string | null | undefined): string | null {
  if (typeof text !== 'string') return null;

  const iso = ISO_RE.exec(text);
  if (iso) return format(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const slash = SLASH_RE.exec(text);
  if (slash) {
    const year = slash[3].length === 2 ? 2000 + Number(slash[3]) : Number(slash[3]);
    return format(year, Number(slash[2]), Number(slash[1]));
  }

  const dayMonth = DAY_MONTH_RE.exec(text);
  if (dayMonth) return format(Number(dayMonth[3]), MONTHS[dayMonth[2].toLowerCase()], Number(dayMonth[1]));

  const monthDay = MONTH_DAY_RE.exec(text);
  if (monthDay) return format(Number(monthDay[3]), MONTHS[monthDay[1].toLowerCase()], Number(monthDay[2]));

  return null;
}
