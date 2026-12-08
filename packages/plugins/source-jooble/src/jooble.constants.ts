import type { PluginCrawlPolicy } from '@ever-jobs/common';

export const JOOBLE_API_BASE_URL = 'https://jooble.org/api';
export const JOOBLE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
};
export const JOOBLE_DEFAULT_PAGE_SIZE = 20;
export const JOOBLE_DEFAULT_RESULTS = 15;

/**
 * Jooble's free plan allows 100 requests a day per key, and a daily-quota 429 never
 * recovers by retry (Spec 10041, plan 11 K2). One request per 14.5 minutes is at
 * most about 99 a day per process (the gap is multiplied by
 * `EVER_JOBS_CRAWL_FLEET_SIZE`); 30 s of slack against Assay's 15-minute keyword
 * cadence. A request with no free slot is refused as `rate_limited` within 2 s.
 */
export const JOOBLE_CRAWL_POLICY: PluginCrawlPolicy = {
  minIntervalMs: 870_000,
  maxQueueWaitMs: 2_000,
  retryStatuses: [502, 503, 504],
};
