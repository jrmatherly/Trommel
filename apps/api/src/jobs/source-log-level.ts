import { isRateLimitText, type ScrapeReason, type SourceDiagnosticDto } from '@ever-jobs/models';
import { isCallerInputRow, isNamedUnregisteredRow } from '@ever-jobs/plugin';

/**
 * Spec 10044 (plan 11 G2) — the level a fan-out logs each source's outcome at,
 * so an operator's ERROR log shows only what needs action.
 */
export type SourceLogLevel = 'debug' | 'warn' | 'error';

type Row = Pick<SourceDiagnosticDto, 'site' | 'reason' | 'detail'>;

const LEVEL_BY_REASON: Readonly<Record<ScrapeReason, SourceLogLevel | ((row: Row) => SourceLogLevel)>> = {
  ok: 'debug',
  empty: 'debug',
  circuit_open: 'debug',
  not_registered: (row) => (isNamedUnregisteredRow(row) ? 'debug' : 'error'),
  robots_disallowed: 'warn',
  robots_unreachable: 'warn',
  blocked: 'warn',
  rate_limited: 'warn',
  timeout: 'warn',
  partial: 'warn',
  browser_unavailable: 'warn',
  // A 429 arrives as `fetch_error`; only its detail tells it from a 5xx.
  fetch_error: (row) => (isRateLimitText(row.detail) ? 'warn' : 'error'),
  // Spec 10050 — a caller's missing input is not the operator's to fix.
  bad_input: (row) => (isCallerInputRow(row) ? 'warn' : 'error'),
  unknown: 'error',
};

export function sourceLogLevel(row: Row): SourceLogLevel {
  const level = LEVEL_BY_REASON[row.reason];
  return typeof level === 'function' ? level(row) : level;
}

/** Upper bound of `EVER_JOBS_LOG_REPEAT_MINUTES`: a week. */
export const MAX_LOG_REPEAT_MINUTES = 10_080;

/**
 * Decides each row's level for one process: a (site, reason, level) logged at
 * warn or error is logged at debug again until `repeatMinutes` have passed (0: never).
 */
export class SourceOutcomeLog {
  private readonly lastLoggedAt = new Map<string, number>();
  private readonly repeatMs: number;

  constructor(
    repeatMinutes: number,
    private readonly now: () => number = Date.now,
  ) {
    this.repeatMs = repeatMinutes * 60_000;
  }

  /** The level to log `row` at; `stopped` rows (a bound stopped the call, or it was not attempted) are debug. */
  levelFor(row: Row, stopped: boolean): SourceLogLevel {
    const level = stopped ? 'debug' : sourceLogLevel(row);
    if (level === 'debug' || this.repeatMs <= 0) return level;
    // The level is part of the key: a 429 warn must not hide a later 5xx error (both `fetch_error`).
    const key = `${row.site}\u0000${row.reason}\u0000${level}`;
    const now = this.now();
    const last = this.lastLoggedAt.get(key);
    if (last !== undefined && now - last < this.repeatMs) return 'debug';
    this.lastLoggedAt.set(key, now);
    return level;
  }
}

/** `<site>: <reason>[ @ <location>][ - <detail>]`; a multi-location row carries its location. */
export function formatSourceOutcome(row: Row & { location?: string }): string {
  const where = row.location ? ` @ ${row.location}` : '';
  return `${row.site}: ${row.reason}${where}${row.detail ? ` - ${row.detail}` : ''}`;
}

const MAX_ACT_ON = 10;

/** The per-search summary line (spec §3.4). `actOn` holds each site once, in fan-out order. */
export function formatSearchOutcome(
  rows: ReadonlyArray<Pick<SourceDiagnosticDto, 'reason'>>,
  actOn: ReadonlyArray<Pick<SourceDiagnosticDto, 'site' | 'reason'>>,
): string {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.reason, (counts.get(row.reason) ?? 0) + 1);
  const byReason = [...counts]
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .map(([reason, n]) => `${reason} ${n}`)
    .join(', ');
  let line = `Search outcome: ${rows.length} rows - ${byReason}`;
  if (actOn.length > 0) {
    const shown = actOn.slice(0, MAX_ACT_ON).map((row) => `${row.site} (${row.reason})`);
    const more = actOn.length - shown.length;
    line += `; act on: ${shown.join(', ')}${more > 0 ? ` +${more} more` : ''}`;
  }
  return line;
}
