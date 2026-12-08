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
