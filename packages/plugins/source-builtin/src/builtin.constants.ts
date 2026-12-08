import type { PluginCrawlPolicy } from '@ever-jobs/common';

/** BuiltIn public site base URL */
export const BUILTIN_BASE_URL = 'https://builtin.com';

/** Cards on one search or list page (Spec 10016, measured 2026-12-07). */
export const BUILTIN_CARDS_PER_PAGE = 25;

/** Pages one scrape may request. */
export const BUILTIN_MAX_PAGES = 40;

/** The page loop stops once this much time has passed since the scrape began. */
export const BUILTIN_LIST_TIME_BUDGET_MS = 45_000;

/** One page at a time, a second apart: the site's terms bar "unreasonably large load". */
export const BUILTIN_CRAWL_POLICY: PluginCrawlPolicy = {
  maxConcurrentPerHost: 1,
  minIntervalMs: 1000,
};

/** The category a term searches without its own entry (`subCategories` 58, software). */
export const BUILTIN_DEFAULT_CATEGORY = 'dev-engineering';

/**
 * The category a path search runs in, by slug. The category filters results
 * (Spec 10016 §3: `data-engineer` under two categories shared no job).
 */
export const BUILTIN_TERM_CATEGORIES: Readonly<Record<string, string>> = {
  'data-scientist': 'data-analytics',
  'data-engineer': 'data-analytics',
  'data-analyst': 'data-analytics',
  'business-intelligence-analyst': 'data-analytics',
  'data-science-intern': 'data-analytics',
  'product-designer': 'design-ux',
  'ux-designer': 'design-ux',
  'ui-designer': 'design-ux',
  'ux-researcher': 'design-ux',
  'graphic-designer': 'design-ux',
  'product-manager': 'product',
  'director-of-product': 'product',
  'marketing-manager': 'marketing',
  'sales-engineer': 'sales',
  'project-manager': 'project-management',
  'scrum-master': 'project-management',
  'technical-writer': 'content',
  'quantitative-researcher': 'finance',
  'quantitative-trader': 'finance',
  'quantitative-trader-intern': 'finance',
  'quantitative-analyst': 'finance',
};

/**
 * The path `Disallow` rules for `/jobs` in the `User-agent: *` group of
 * `__tests__/fixtures/robots.2026-12-07.txt`. Most are substrings, so a term
 * such as `other` is refused anywhere in the path.
 */
export const BUILTIN_REFUSED_PATH_PATTERNS: readonly RegExp[] = [
  /^\/jobs\/office/,
  /^\/jobs\/.*size/,
  /^\/jobs\/.*other/,
  /^\/jobs\/.*dev-engineering\/.*sales-engineer/,
  /^\/jobs\/.*not-specified/,
  /^\/jobs\/.*mid-level/,
  /^\/jobs\/.*analytics-industry/,
  /^\/jobs\/.*business-intelligence-industry/,
  /^\/jobs\/.*coupons/,
  /^\/jobs\/.*kids-family/,
  /^\/jobs\/.*consumer-web/,
  /^\/jobs\/.*angel-vcfirm/,
  /^\/jobs\/.*co-working-space-incubator/,
  /^\/jobs\/.*machine-learning-industry/,
  /^\/jobs\/.*sales-industry/,
  /^\/jobs\/.*sharing-economy/,
  /^\/jobs\/.*on-demand/,
  /^\/jobs\/.*enterprise-web/,
  /^\/jobs\/.*professional-services/,
  /^\/jobs\/.*events/,
  /^\/jobs\/.*financial-services/,
  /^\/jobs\/.*hardware-industry/,
  /^\/jobs\/.*hr-tech/,
  /^\/jobs\/.*insurance/,
  /^\/jobs\/.*marketing-tech/,
  /^\/jobs\/.*nanotechnology/,
  /^\/jobs\/.*news-entertainment/,
  /^\/jobs\/.*payments/,
  /^\/jobs\/.*pet$/,
  /^\/jobs\/.*productivity/,
  /^\/jobs\/.*retail/,
  /^\/jobs\/.*security-industry/,
  /^\/jobs\/.*travel/,
  /^\/jobs\/.*virtual-reality/,
  /^\/jobs\/.*wearables/,
  /^\/jobs\/.*agriculture/,
  /^\/jobs\/.*hospitality/,
  /^\/jobs\/.*chemical/,
  /^\/jobs\/.*appliances/,
  /^\/jobs\/.*construction/,
  /^\/jobs\/.*proptech/,
  /^\/jobs.*seattle/,
  /^\/jobs.*san-francisco/,
  /^\/jobs.*boston/,
  /^\/jobs.*austin/,
  /^\/jobs.*colorado/,
  /^\/jobs.*los-angeles/,
  /^\/jobs.*chicago/,
  /^\/jobs.*new-york-city/,
];

/** Request headers. The User-Agent is the global honest identity. */
export const BUILTIN_HEADERS: Record<string, string> = {
  Accept: 'text/html,application/xhtml+xml',
};

/**
 * Map BuiltIn job types to standard types.
 * @deprecated Read only by the deprecated `processJob`; removal target 0.8.0.
 */
export const BUILTIN_JOB_TYPES: Record<string, string> = {
  'Full-Time': 'fulltime',
  'Part-Time': 'parttime',
  Contract: 'contract',
  Internship: 'internship',
  Temporary: 'temporary',
};
