import type { PluginCrawlPolicy } from '@ever-jobs/common';

/** Dice REST API endpoint for job search */
export const DICE_API_URL = 'https://job-search-api.svc.dhigroupinc.com/v1/dice/jobs/search';

/** Dice HTML search URL (fallback) */
export const DICE_SEARCH_URL = 'https://www.dice.com/jobs';

/** The job page, keyed by the search API's `guid` (Spec 10018 §3.3). */
export const DICE_JOB_DETAIL_URL = 'https://www.dice.com/job-detail/';

/**
 * The fields `mapDiceSearchJob` reads. `fields=` replaces the API's default set
 * rather than adding to it (Spec 10018 §3.1), so every field read is named here.
 */
export const DICE_SEARCH_FIELDS = [
  'id',
  'jobId',
  'guid',
  'title',
  'companyName',
  'summary',
  'detailsPageUrl',
  'postedDate',
  'modifiedDate',
  'jobLocation',
  'salary',
  'employmentType',
  'isRemote',
  'workplaceTypes',
  // Spec 10043: the posting account, part of `postingFingerprint`.
  'clientBrandId',
].join('|');

/** One request at a time per host, a second apart: job pages are fetched one by one. */
export const DICE_CRAWL_POLICY: PluginCrawlPolicy = {
  maxConcurrentPerHost: 1,
  minIntervalMs: 1000,
};

/** Default headers for Dice REST API */
export const DICE_API_HEADERS: Record<string, string> = {
  Accept: 'application/json',
  'Content-Type': 'application/json',
  'x-api-key': '1YAt0R9wBg4WfsF9VB2778F5CHLAPMVW3WAZcKd8',
};

/** Default headers for HTML fallback */
export const DICE_HEADERS: Record<string, string> = {
  Accept: 'text/html,application/xhtml+xml',
  'Accept-Language': 'en-US,en;q=0.9',
};

/** Page size per request */
export const DICE_PAGE_SIZE = 20;

/** Job pages fetched per scrape by `descriptionDepth`; unset or unknown means `detail-25` (Spec 10018 §4.2). */
export const DICE_DETAIL_BUDGET = { board: 0, 'detail-25': 25, 'detail-all': 100 } as const;

/** Operator cap on job pages fetched per scrape, a non-negative integer. */
export const DICE_MAX_DETAIL_FETCHES_ENV = 'DICE_MAX_DETAIL_FETCHES';

/**
 * Operator switch, `true` or `false` (default): send the job page's `validThrough` as `expiresAt`
 * (Spec 10029). Off until Assay keeps a stored expiry when a run sends none (Q-160).
 */
export const DICE_SEND_EXPIRES_AT_ENV = 'DICE_SEND_EXPIRES_AT';

/** The detail phase starts no fetch after this long, well inside the fan-out deadline. */
export const DICE_DETAIL_TIME_BUDGET_MS = 45_000;

export const DICE_DETAIL_CACHE_MAX = 2000;
export const DICE_DETAIL_CACHE_TTL_MS = 7 * 24 * 3_600_000;

/** Description HTML kept per cached job; captured pages hold 5,000 to 8,200 characters. */
export const DICE_DETAIL_HTML_MAX = 50_000;
