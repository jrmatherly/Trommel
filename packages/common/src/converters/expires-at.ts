/**
 * Expiry instant for `JobPostDto.expiresAt` (Spec 10025): when a posting stops
 * taking applications, as an ISO-8601 UTC instant ending in `Z`.
 */

export interface ExpiresAtOptions {
  /**
   * Read only the value's calendar day and end it at `23:59:59.999Z`: for an
   * apply-by date a source sends as midnight (bdjobs `deadlineDB`).
   */
  dateOnly?: boolean;
}

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** Nothing on a job board predates this; an earlier value is a parsing artefact. */
const MIN_PLAUSIBLE_MS = Date.UTC(2000, 0, 1);
/**
 * From the year 9000 on a date is a "never expires" placeholder (`9999-12-31`),
 * not a deadline; this also keeps values inside the `Date` range (`8.64e15`).
 */
const NO_EXPIRY_FROM_MS = Date.UTC(9000, 0, 1);
/** Epoch values below this are seconds (1e11 s is the year 5138; 1e11 ms is 1973). */
const EPOCH_SECONDS_BELOW = 1e11;

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?([Zz]|[+-]\d{2}(?::?\d{2})?)?$/;

/** Milliseconds of 00:00Z on a real calendar day, else `NaN` (no `Date` roll-over). */
function utcDayMs(year: number, month: number, day: number): number {
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? ms
    : Number.NaN;
}

function endOfUtcDay(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS + DAY_MS - 1;
}

function toIso(ms: number): string | undefined {
  return Number.isFinite(ms) && ms >= MIN_PLAUSIBLE_MS && ms < NO_EXPIRY_FROM_MS ? new Date(ms).toISOString() : undefined;
}

/**
 * - ISO date-time (`T`, `t` or a space between date and time) with `Z` or a
 *   `±hh[:mm]` offset: that instant.
 * - ISO date-time without a zone: read as UTC.
 * - `YYYY-MM-DD`: that day's `23:59:59.999Z` (late rather than early).
 * - `dateOnly`: any accepted value becomes its day as written (a string's
 *   `YYYY-MM-DD`, a number's UTC day) at `23:59:59.999Z`.
 * - A finite number: epoch seconds below `1e11`, else milliseconds.
 * - Anything else, an impossible date or time, or an instant before
 *   2000-01-01 or from the year 9000 on (a "never expires" placeholder):
 *   `undefined`. Never throws.
 */
export function toExpiresAt(value: unknown, opts: ExpiresAtOptions = {}): string | undefined {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return undefined;
    const ms = value < EPOCH_SECONDS_BELOW ? value * SECOND_MS : value;
    if (!opts.dateOnly) return toIso(ms);
    return toIso(ms) === undefined ? undefined : toIso(endOfUtcDay(ms));
  }
  if (typeof value !== 'string') return undefined;

  const text = value.trim();
  const dateOnly = DATE_ONLY_RE.exec(text);
  if (dateOnly) {
    return toIso(endOfUtcDay(utcDayMs(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]))));
  }

  const match = ISO_DATETIME_RE.exec(text);
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second, fraction, zone] = match;
  const dayMs = utcDayMs(Number(year), Number(month), Number(day));
  const h = Number(hour);
  const m = Number(minute);
  const s = second === undefined ? 0 : Number(second);
  if (!Number.isFinite(dayMs) || h > 23 || m > 59 || s > 59) return undefined;

  let offsetMinutes = 0;
  if (zone !== undefined && zone !== 'Z' && zone !== 'z') {
    const offsetHours = Number(zone.slice(1, 3));
    const offsetMins = Number(zone.slice(3).replace(':', '') || '0');
    if (offsetHours > 23 || offsetMins > 59) return undefined;
    offsetMinutes = (zone[0] === '-' ? -1 : 1) * (offsetHours * 60 + offsetMins);
  }
  if (opts.dateOnly) return toIso(endOfUtcDay(dayMs));

  const ms = fraction === undefined ? 0 : Number(`${fraction}00`.slice(0, 3));
  return toIso(dayMs + h * HOUR_MS + m * MINUTE_MS + s * SECOND_MS + ms - offsetMinutes * MINUTE_MS);
}
