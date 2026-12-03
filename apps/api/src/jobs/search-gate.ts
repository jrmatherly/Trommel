import { Logger, ServiceUnavailableException } from '@nestjs/common';

export const MAX_CONCURRENT_SEARCHES_ENV_VAR = 'EVER_JOBS_MAX_CONCURRENT_SEARCHES';
export const DEFAULT_MAX_CONCURRENT_SEARCHES = 8;

export class SearchBusyException extends ServiceUnavailableException {
  constructor() {
    super('Too many searches are running. Retry in a few seconds.');
  }
}

const logger = new Logger('SearchGate');
let running = 0;

/** `0` means no limit; anything that is not a non-negative integer falls back to the default. */
function maxConcurrentSearches(): number {
  const raw = process.env[MAX_CONCURRENT_SEARCHES_ENV_VAR]?.trim();
  const value = raw ? Number(raw) : NaN;
  return Number.isInteger(value) && value >= 0 ? value : DEFAULT_MAX_CONCURRENT_SEARCHES;
}

/**
 * Runs one search fan-out in a process-wide slot, or refuses it at once when every
 * slot is taken. Not queued: a waiting request would hold its socket, and callers
 * time out on their own.
 */
export async function runWithSearchSlot<T>(fn: () => Promise<T>): Promise<T> {
  const max = maxConcurrentSearches();
  if (max > 0 && running >= max) {
    logger.warn(`Search refused: ${running} running, limit ${max}`);
    throw new SearchBusyException();
  }
  running++;
  try {
    return await fn();
  } finally {
    running--;
  }
}

/** For tests: forget every slot taken. */
export function resetSearchGate(): void {
  running = 0;
}
