import type { PluginCrawlPolicy } from '@ever-jobs/common';

/** The v2 jobs API; robots.txt allows `/api/v2` and refuses the rest of `/api/` (Spec 10027). */
export const FOURDAYWEEK_API_URL = 'https://4dayweek.io/api/v2/jobs';

/** No `User-Agent`: the client's honest identity applies. */
export const FOURDAYWEEK_HEADERS: Record<string, string> = {
  Accept: 'application/json',
};

/** The API's largest `limit`. */
export const FOURDAYWEEK_MAX_PAGE_SIZE = 100;

/** Pages read per scrape at most, so an API that ignores `page` cannot loop the scrape. */
export const FOURDAYWEEK_MAX_PAGES = 50;

/** One request a second, inside the site's 60 a minute per IP (`llms.txt`). */
export const FOURDAYWEEK_CRAWL_POLICY: PluginCrawlPolicy = {
  maxConcurrentPerHost: 1,
  minIntervalMs: 1000,
};

/** v2 sends salaries in hundredths of the currency unit (`openapi.yaml`; Spec 10027 §2). */
export const FOURDAYWEEK_SALARY_DIVISOR = 100;

/** `work_arrangement` as the `workFromHomeType` values Assay reads. */
export const FOURDAYWEEK_WORK_FROM_HOME_TYPES: Record<string, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'On Site',
};
