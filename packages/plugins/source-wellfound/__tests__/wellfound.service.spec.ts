import 'reflect-metadata';

const mockGet = jest.fn();
const mockSetHeaders = jest.fn();
const mockCreateHttpClient = jest.fn();
const mockScrapeContext = jest.fn();
const mockGetPage = jest.fn();
const mockBrowserClose = jest.fn();

jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: (...args: unknown[]) => mockCreateHttpClient(...args),
  getScrapeContext: () => mockScrapeContext(),
  BrowserPool: {
    getPage: (...args: unknown[]) => mockGetPage(...args),
    close: (...args: unknown[]) => mockBrowserClose(...args),
    // The real navigate() ends in page.goto; the fake page records it.
    navigate: (page: { goto: (url: string, opts?: unknown) => unknown }, url: string, opts?: unknown) => page.goto(url, opts),
  },
}));

import { SOURCE_PLUGIN_METADATA } from '@ever-jobs/plugin';
import { DescriptionFormat, JobPostDto, JobType, ScraperInputDto } from '@ever-jobs/models';
import {
  WELLFOUND_CRAWL_POLICY,
  WELLFOUND_DETAIL_TIME_BUDGET_MS,
  WELLFOUND_FETCH_MODE_ENV,
  WELLFOUND_MIN_INTERVAL_MS,
  WELLFOUND_MAX_PAGES,
  WELLFOUND_ROUTE_MODE_ENV,
  WELLFOUND_USER_AGENT,
  WellfoundService,
} from '../src';
import { resetWellfoundDetailCache, wellfoundDetailRuntime } from '../src/wellfound.detail';
import { htmlPage, landingPayload, LandingOptions, loadJsonFixture, readFixture } from './fixtures/builders';

/**
 * Spec 1708: the Wellfound aggregator search over plain HTTP, with every
 * network edge mocked (HTTP client, browser pool). These tests read the list
 * pages only (`descriptionDepth: 'board'`); Spec 10019's job pages are below.
 */

type Reply = { status: number; data: string } | Error;

const BASE = 'https://wellfound.com';
const page = (options: LandingOptions, html: { beacon?: boolean } = {}): Reply => ({
  status: 200,
  data: htmlPage(landingPayload(options), html),
});
const notFound = (): Reply => ({ status: 404, data: '<html><body>Not found</body></html>' });

/** Route GETs by URL; anything unrouted is a 404. */
function routeHttp(routes: Record<string, Reply>): void {
  mockGet.mockImplementation(async (url: string) => {
    const reply = routes[url] ?? notFound();
    if (reply instanceof Error) throw reply;
    return reply;
  });
}

const requestedUrls = (): string[] => mockGet.mock.calls.map((c) => c[0] as string);

const input = (partial: Partial<ScraperInputDto> = {}): ScraperInputDto =>
  new ScraperInputDto({ resultsWanted: 15, descriptionDepth: 'board', ...partial } as ScraperInputDto);

const ids = (jobs: { id?: string | null }[]): string[] => jobs.map((j) => String(j.id).replace('wellfound-', ''));

describe('WellfoundService (Spec 1708)', () => {
  let service: WellfoundService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockGet.mockReset();
    mockCreateHttpClient.mockImplementation(() => ({ get: mockGet, setHeaders: mockSetHeaders }));
    mockScrapeContext.mockReset();
    mockGetPage.mockRejectedValue(new Error('browser must not be used'));
    delete process.env[WELLFOUND_FETCH_MODE_ENV];
    delete process.env[WELLFOUND_ROUTE_MODE_ENV];
    service = new WellfoundService();
  });

  afterAll(() => {
    delete process.env[WELLFOUND_FETCH_MODE_ENV];
    delete process.env[WELLFOUND_ROUTE_MODE_ENV];
  });

  describe('happy path over HTTP', () => {
    it('returns jobs from one GET without the browser or diagnostics', async () => {
      const nd = loadJsonFixture('role-location.p1.2026-12-07.json');
      routeHttp({ [`${BASE}/role/l/software-engineer/san-francisco`]: { status: 200, data: htmlPage(nd) } });

      const res = await service.scrape(input({ searchTerm: 'Software Engineer', location: 'San Francisco, CA', resultsWanted: 5 }));

      expect(res.jobs).toHaveLength(5);
      expect(ids(res.jobs)).toEqual(['3272257', '4766659', '4901966', '5150992', '5150990']);
      expect(res.jobs[0]).toMatchObject({
        companyName: 'Agave API',
        jobUrl: 'https://wellfound.com/jobs/3272257-software-engineer',
        datePosted: '2026-11-23',
      });
      expect(res.diagnostics).toBeUndefined();
      expect(mockGet).toHaveBeenCalledTimes(1);
      expect(mockGetPage).not.toHaveBeenCalled();
    });

    it('sends the honest UA, pins redirects and lets 403/404 through for classification', async () => {
      routeHttp({ [`${BASE}/role/software-engineer`]: page({ startups: [{ id: '1', listings: ['a'] }] }) });

      await service.scrape(input({ searchTerm: 'software engineer' }));

      const options = mockCreateHttpClient.mock.calls[0][0];
      expect(options.userAgent).toBe(WELLFOUND_USER_AGENT);
      expect(options.allowedRedirectHosts).toEqual(['wellfound.com']);
      expect(mockSetHeaders).toHaveBeenCalledWith(expect.objectContaining({ Accept: 'text/html,application/xhtml+xml' }));
      const config = mockGet.mock.calls[0][1];
      expect(config.responseType).toBe('text');
      expect(config.validateStatus(200)).toBe(true);
      expect(config.validateStatus(403)).toBe(true);
      expect(config.validateStatus(404)).toBe(true);
      expect(config.validateStatus(429)).toBe(false);
      expect(config.validateStatus(503)).toBe(false);
    });

    it('a caller-supplied userAgent still wins', async () => {
      routeHttp({ [`${BASE}/jobs`]: page({ startups: [{ id: '1', listings: ['a'] }] }) });
      await service.scrape(input({ userAgent: 'CallerBot/2.0' }));
      expect(mockCreateHttpClient.mock.calls[0][0].userAgent).toBe('CallerBot/2.0');
    });

    it('passes the full proxies array to the HTTP client (regression: only proxies[0] was used)', async () => {
      routeHttp({ [`${BASE}/jobs`]: page({ startups: [{ id: '1', listings: ['a'] }] }) });
      await service.scrape(input({ proxies: ['http://p1:8080', 'http://p2:8080', 'http://p3:8080'] }));
      expect(mockCreateHttpClient.mock.calls[0][0].proxies).toEqual(['http://p1:8080', 'http://p2:8080', 'http://p3:8080']);
    });
  });

  describe('pagination', () => {
    it('reads pages sequentially, de-duplicates, and stops at pageCount', async () => {
      routeHttp({
        [`${BASE}/role/software-engineer`]: page({ pageCount: 2, startups: [{ id: '1', listings: ['a', 'b', 'c'] }] }),
        [`${BASE}/role/software-engineer?page=2`]: page({ page: 2, pageCount: 2, startups: [{ id: '1', listings: ['c', 'd'] }] }),
      });
      let inFlight = 0;
      let maxInFlight = 0;
      const routed = mockGet.getMockImplementation()!;
      mockGet.mockImplementation(async (url: string, config: unknown) => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 5));
        try {
          return await routed(url, config);
        } finally {
          inFlight--;
        }
      });

      const res = await service.scrape(input({ searchTerm: 'software engineer', resultsWanted: 50 }));

      expect(ids(res.jobs)).toEqual(['a', 'b', 'c', 'd']);
      expect(requestedUrls()).toEqual([`${BASE}/role/software-engineer`, `${BASE}/role/software-engineer?page=2`]);
      expect(maxInFlight).toBe(1);
      expect(res.diagnostics).toBeUndefined();
    });

    it('stops when a page adds no new listing', async () => {
      routeHttp({
        [`${BASE}/role/software-engineer`]: page({ pageCount: 5, startups: [{ id: '1', listings: ['a', 'b'] }] }),
        [`${BASE}/role/software-engineer?page=2`]: page({ page: 2, pageCount: 5, startups: [{ id: '1', listings: ['a', 'b'] }] }),
      });

      const res = await service.scrape(input({ searchTerm: 'software engineer', resultsWanted: 50 }));

      expect(ids(res.jobs)).toEqual(['a', 'b']);
      expect(mockGet).toHaveBeenCalledTimes(2);
    });

    it(`never reads more than ${WELLFOUND_MAX_PAGES} pages, even when the site declares 45`, async () => {
      const routes: Record<string, Reply> = {};
      for (let n = 1; n <= 45; n++) {
        const url = n === 1 ? `${BASE}/role/software-engineer` : `${BASE}/role/software-engineer?page=${n}`;
        routes[url] = page({ page: n, pageCount: 45, startups: [{ id: `s${n}`, listings: [`p${n}a`, `p${n}b`] }] });
      }
      routeHttp(routes);

      const res = await service.scrape(input({ searchTerm: 'software engineer', resultsWanted: 1000 }));

      expect(mockGet).toHaveBeenCalledTimes(WELLFOUND_MAX_PAGES);
      expect(res.jobs).toHaveLength(WELLFOUND_MAX_PAGES * 2);
    });

    it('stops as soon as offset + resultsWanted listings matched', async () => {
      routeHttp({
        [`${BASE}/role/software-engineer`]: page({ pageCount: 3, startups: [{ id: '1', listings: ['a', 'b'] }] }),
        [`${BASE}/role/software-engineer?page=2`]: page({ page: 2, pageCount: 3, startups: [{ id: '2', listings: ['c', 'd'] }] }),
        [`${BASE}/role/software-engineer?page=3`]: page({ page: 3, pageCount: 3, startups: [{ id: '3', listings: ['e'] }] }),
      });

      const res = await service.scrape(input({ searchTerm: 'software engineer', resultsWanted: 2, offset: 1 }));

      expect(ids(res.jobs)).toEqual(['b', 'c']);
      expect(mockGet).toHaveBeenCalledTimes(2);
    });

    it('a failure on page 2 keeps the page-1 jobs and reports partial', async () => {
      routeHttp({
        [`${BASE}/role/software-engineer`]: page({ pageCount: 3, startups: [{ id: '1', listings: ['a', 'b'] }] }),
        [`${BASE}/role/software-engineer?page=2`]: new Error('Request failed with status code 503'),
      });

      const res = await service.scrape(input({ searchTerm: 'software engineer', resultsWanted: 10 }));

      expect(ids(res.jobs)).toEqual(['a', 'b']);
      expect(res.diagnostics?.reason).toBe('partial');
      expect(res.diagnostics?.detail).toContain('fetch_error');
    });

    it('a challenge on page 2 keeps the page-1 jobs and reports partial', async () => {
      routeHttp({
        [`${BASE}/role/software-engineer`]: page({ pageCount: 3, startups: [{ id: '1', listings: ['a'] }] }),
        [`${BASE}/role/software-engineer?page=2`]: { status: 403, data: readFixture('interstitial.synthetic.html') },
      });

      const res = await service.scrape(input({ searchTerm: 'software engineer', resultsWanted: 10 }));

      expect(ids(res.jobs)).toEqual(['a']);
      expect(res.diagnostics?.reason).toBe('partial');
      expect(res.diagnostics?.detail).toContain('blocked');
    });

    it('a page-2 failure with nothing matched yet reports the failure itself', async () => {
      routeHttp({
        [`${BASE}/role/software-engineer`]: page({
          pageCount: 3,
          startups: [{ id: '1', listings: ['a'] }],
          listings: { a: { jobType: 'part-time' } },
        }),
        [`${BASE}/role/software-engineer?page=2`]: new Error('socket hang up'),
      });

      const res = await service.scrape(input({ searchTerm: 'software engineer', jobType: JobType.FULL_TIME }));

      expect(res.jobs).toEqual([]);
      expect(res.diagnostics?.reason).toBe('fetch_error');
    });
  });

  describe('challenge handling', () => {
    it('a 200 page carrying the CDN beacon and a valid payload is data, not a challenge (regression)', async () => {
      routeHttp({
        [`${BASE}/role/software-engineer`]: page({ startups: [{ id: '1', listings: ['a', 'b'] }] }, { beacon: true }),
      });

      const res = await service.scrape(input({ searchTerm: 'software engineer' }));

      expect(ids(res.jobs)).toEqual(['a', 'b']);
      expect(res.diagnostics).toBeUndefined();
      expect(mockGetPage).not.toHaveBeenCalled();
    });

    it('a 403 interstitial is reported as blocked and never worked around with a browser', async () => {
      routeHttp({ [`${BASE}/role/software-engineer`]: { status: 403, data: readFixture('interstitial.synthetic.html') } });

      const res = await service.scrape(input({ searchTerm: 'software engineer' }));

      expect(res.jobs).toEqual([]);
      expect(res.diagnostics?.reason).toBe('blocked');
      expect(res.diagnostics?.detail).toContain('403');
      expect(mockGetPage).not.toHaveBeenCalled();
      expect(mockGet).toHaveBeenCalledTimes(1);
    });

    it('a 200 interstitial without payload is blocked too', async () => {
      routeHttp({ [`${BASE}/jobs`]: { status: 200, data: readFixture('interstitial.synthetic.html') } });
      const res = await service.scrape(input({}));
      expect(res.diagnostics?.reason).toBe('blocked');
    });
  });

  describe('fallback chain', () => {
    it('a 404 role/location page falls back to the role page with a local location filter', async () => {
      routeHttp({
        [`${BASE}/role/software-engineer`]: page({
          startups: [{ id: '1', listings: ['sf', 'tor', 'nyc'] }],
          listings: {
            sf: { locationNames: ['San Francisco'] },
            tor: { locationNames: ['Toronto'] },
            nyc: { locationNames: ['New York City'], acceptedRemoteLocationNames: [] },
          },
        }),
      });

      const res = await service.scrape(input({ searchTerm: 'software engineer', location: 'Toronto, ON' }));

      expect(requestedUrls()).toEqual([`${BASE}/role/l/software-engineer/toronto`, `${BASE}/role/software-engineer`]);
      expect(ids(res.jobs)).toEqual(['tor']);
    });

    it('a not-found page (/_error) moves on to the next route', async () => {
      const errorPage = { page: '/_error', query: {}, props: { pageProps: { statusCode: 404 } } };
      routeHttp({
        [`${BASE}/role/data-wrangler`]: { status: 200, data: htmlPage(errorPage) },
        [`${BASE}/jobs`]: page({
          startups: [{ id: '1', listings: ['x', 'y'] }],
          listings: { x: { title: 'Data Wrangler' }, y: { title: 'Designer' } },
          roleKeyword: null,
        }),
      });

      const res = await service.scrape(input({ searchTerm: 'data wrangler' }));

      expect(requestedUrls()).toEqual([`${BASE}/role/data-wrangler`, `${BASE}/jobs`]);
      expect(ids(res.jobs)).toEqual(['x']);
    });

    it('a role page that resolves to a different role is not trusted', async () => {
      routeHttp({
        [`${BASE}/role/rust-backend`]: page({ role: 'backend-engineer', startups: [{ id: '1', listings: ['z'] }] }),
        [`${BASE}/jobs`]: page({
          roleKeyword: null,
          startups: [{ id: '2', listings: ['r', 'b'] }],
          listings: { r: { title: 'Rust Backend Engineer' }, b: { title: 'Backend Engineer' } },
        }),
      });

      const res = await service.scrape(input({ searchTerm: 'rust backend' }));

      expect(requestedUrls()).toEqual([`${BASE}/role/rust-backend`, `${BASE}/jobs`]);
      expect(ids(res.jobs)).toEqual(['r']);
    });

    it('every route missing → empty with a detail', async () => {
      routeHttp({});
      const res = await service.scrape(input({ searchTerm: 'software engineer', location: 'Atlantis' }));
      expect(res.jobs).toEqual([]);
      expect(res.diagnostics).toEqual({ reason: 'empty', detail: 'no landing page for role/location' });
      expect(mockGet).toHaveBeenCalledTimes(3);
    });

    it('isRemote selects /role/r/ and keeps remote-eligible listings only on the feed fallback', async () => {
      routeHttp({
        [`${BASE}/jobs`]: page({
          roleKeyword: null,
          startups: [{ id: '1', listings: ['rem', 'onsite'] }],
          listings: { rem: { remote: true }, onsite: { remote: false } },
        }),
      });

      const res = await service.scrape(input({ searchTerm: 'software engineer', isRemote: true }));

      expect(requestedUrls()).toEqual([`${BASE}/role/r/software-engineer`, `${BASE}/jobs`]);
      expect(ids(res.jobs)).toEqual(['rem']);
    });
  });

  describe('diagnostics', () => {
    it('a payload without apolloState is structure drift (unknown)', async () => {
      routeHttp({ [`${BASE}/role/software-engineer`]: { status: 200, data: htmlPage({ page: '/seoLanding/roleSearch', props: { pageProps: {} } }) } });
      const res = await service.scrape(input({ searchTerm: 'software engineer' }));
      expect(res.diagnostics).toEqual({ reason: 'unknown', detail: 'payload shape changed: no apolloState.data' });
    });

    it('listings fetched but none matching the filters → empty with counts', async () => {
      routeHttp({
        [`${BASE}/role/software-engineer`]: page({
          startups: [{ id: '1', listings: ['a', 'b'] }],
          listings: { a: { jobType: 'part-time' }, b: { jobType: 'contract' } },
        }),
      });
      const res = await service.scrape(input({ searchTerm: 'software engineer', jobType: JobType.FULL_TIME }));
      expect(res.diagnostics).toEqual({ reason: 'empty', detail: '2 listings fetched, 0 matched filters' });
    });

    it('a page-1 network error is classified', async () => {
      routeHttp({ [`${BASE}/role/software-engineer`]: new Error('getaddrinfo ENOTFOUND wellfound.com') });
      const res = await service.scrape(input({ searchTerm: 'software engineer' }));
      expect(res.jobs).toEqual([]);
      expect(res.diagnostics?.reason).toBe('fetch_error');
    });

    it('a 200 page with no payload at all ends as empty after the chain', async () => {
      routeHttp({
        [`${BASE}/role/software-engineer`]: { status: 200, data: '<html><body>maintenance</body></html>' },
        [`${BASE}/jobs`]: { status: 200, data: '<html><body>maintenance</body></html>' },
      });
      const res = await service.scrape(input({ searchTerm: 'software engineer' }));
      expect(res.diagnostics).toEqual({ reason: 'empty', detail: 'no __NEXT_DATA__ payload on the landing pages' });
    });
  });

  describe('input filters', () => {
    it('hoursOld drops older listings (the feed is not date-ordered, so it never stops early)', async () => {
      const nowSec = Math.floor(Date.now() / 1000);
      routeHttp({
        [`${BASE}/role/software-engineer`]: page({
          startups: [{ id: '1', listings: ['old', 'new', 'undated'] }],
          listings: { old: { liveStartAt: nowSec - 72 * 3600 }, new: { liveStartAt: nowSec - 3600 }, undated: { liveStartAt: null } },
        }),
      });
      const res = await service.scrape(input({ searchTerm: 'software engineer', hoursOld: 24 }));
      expect(ids(res.jobs)).toEqual(['new', 'undated']);
    });

    it('jobType keeps matching listings only', async () => {
      routeHttp({
        [`${BASE}/role/software-engineer`]: page({
          startups: [{ id: '1', listings: ['ft', 'intern'] }],
          listings: { ft: { jobType: 'full-time' }, intern: { jobType: 'internship' } },
        }),
      });
      const res = await service.scrape(input({ searchTerm: 'software engineer', jobType: JobType.INTERNSHIP }));
      expect(ids(res.jobs)).toEqual(['intern']);
    });

    it('offset skips matching listings in site order', async () => {
      routeHttp({ [`${BASE}/role/software-engineer`]: page({ startups: [{ id: '1', listings: ['a', 'b', 'c'] }] }) });
      const res = await service.scrape(input({ searchTerm: 'software engineer', offset: 2 }));
      expect(ids(res.jobs)).toEqual(['c']);
      const past = await service.scrape(input({ searchTerm: 'software engineer', offset: 5 }));
      expect(past.jobs).toEqual([]);
      expect(past.diagnostics?.reason).toBe('empty');
    });
  });

  describe('operator options', () => {
    it('WELLFOUND_ROUTE_MODE=feed reads only /jobs and filters locally', async () => {
      process.env[WELLFOUND_ROUTE_MODE_ENV] = 'feed';
      routeHttp({
        [`${BASE}/jobs`]: page({
          roleKeyword: null,
          startups: [{ id: '1', listings: ['a', 'b'] }],
          listings: { a: { title: 'Rust Engineer' }, b: { title: 'Designer' } },
        }),
      });
      const res = await service.scrape(input({ searchTerm: 'rust' }));
      expect(requestedUrls()).toEqual([`${BASE}/jobs`]);
      expect(ids(res.jobs)).toEqual(['a']);
    });

    it('an unrecognised option value falls back to the default', async () => {
      process.env[WELLFOUND_FETCH_MODE_ENV] = 'turbo';
      routeHttp({ [`${BASE}/jobs`]: page({ startups: [{ id: '1', listings: ['a'] }] }) });
      const res = await service.scrape(input({}));
      expect(ids(res.jobs)).toEqual(['a']);
      expect(mockGetPage).not.toHaveBeenCalled();
    });

    describe('WELLFOUND_FETCH_MODE=browser (the pre-Spec-1708 transport)', () => {
      function fakeBrowserPage(pages: Record<string, { status: number; nd?: unknown; html?: string }>) {
        let current = '';
        const context = { close: jest.fn().mockResolvedValue(undefined) };
        return {
          goto: jest.fn(async (url: string) => {
            current = url;
            return { status: () => pages[url]?.status ?? 404 };
          }),
          evaluate: jest.fn(async () => (pages[current]?.nd ? JSON.stringify(pages[current].nd) : null)),
          content: jest.fn(async () => pages[current]?.html ?? ''),
          close: jest.fn().mockResolvedValue(undefined),
          context: () => context,
          contextClose: context.close,
        };
      }

      beforeEach(() => {
        process.env[WELLFOUND_FETCH_MODE_ENV] = 'browser';
      });

      it('reads every page through one browser page, without stealth, and closes it', async () => {
        const fake = fakeBrowserPage({
          [`${BASE}/role/software-engineer`]: { status: 200, nd: landingPayload({ pageCount: 2, startups: [{ id: '1', listings: ['a'] }] }) },
          [`${BASE}/role/software-engineer?page=2`]: {
            status: 200,
            nd: landingPayload({ page: 2, pageCount: 2, startups: [{ id: '2', listings: ['b'] }] }),
          },
        });
        mockGetPage.mockReset();
        mockGetPage.mockResolvedValue(fake);

        const res = await service.scrape(input({ searchTerm: 'software engineer', proxies: ['http://p1:1', 'http://p2:2'] }));

        expect(ids(res.jobs)).toEqual(['a', 'b']);
        expect(mockGetPage).toHaveBeenCalledTimes(1);
        expect(mockGetPage).toHaveBeenCalledWith({ proxy: 'http://p1:1' });
        expect(fake.goto).toHaveBeenCalledTimes(2);
        expect(mockGet).not.toHaveBeenCalled();
        expect(fake.close).toHaveBeenCalled();
        expect(fake.contextClose).toHaveBeenCalled();
      });

      it('an interstitial in the browser is blocked', async () => {
        const fake = fakeBrowserPage({
          [`${BASE}/role/software-engineer`]: { status: 403, html: readFixture('interstitial.synthetic.html') },
        });
        mockGetPage.mockReset();
        mockGetPage.mockResolvedValue(fake);
        const res = await service.scrape(input({ searchTerm: 'software engineer' }));
        expect(res.diagnostics?.reason).toBe('blocked');
        expect(fake.close).toHaveBeenCalled();
      });

      it('a missing browser is browser_unavailable', async () => {
        mockGetPage.mockReset();
        mockGetPage.mockRejectedValue(new Error("browserType.launch: Executable doesn't exist at /ms-playwright/chromium"));
        const res = await service.scrape(input({ searchTerm: 'software engineer' }));
        expect(res.diagnostics?.reason).toBe('browser_unavailable');
      });
    });
  });

  it('keeps no per-run state on the singleton: two concurrent scrapes do not mix', async () => {
    routeHttp({
      [`${BASE}/role/software-engineer`]: page({ pageCount: 2, startups: [{ id: '1', listings: ['se1'] }] }),
      [`${BASE}/role/software-engineer?page=2`]: page({ page: 2, pageCount: 2, startups: [{ id: '2', listings: ['se2'] }] }),
      [`${BASE}/role/designer`]: page({ role: 'designer', pageCount: 2, startups: [{ id: '3', listings: ['d1'] }] }),
      [`${BASE}/role/designer?page=2`]: page({ role: 'designer', page: 2, pageCount: 2, startups: [{ id: '4', listings: ['d2'] }] }),
    });

    const [a, b] = await Promise.all([
      service.scrape(input({ searchTerm: 'software engineer', resultsWanted: 10 })),
      service.scrape(input({ searchTerm: 'designer', resultsWanted: 10 })),
    ]);

    expect(ids(a.jobs)).toEqual(['se1', 'se2']);
    expect(ids(b.jobs)).toEqual(['d1', 'd2']);
    expect(mockCreateHttpClient).toHaveBeenCalledTimes(2);
  });

  it('onModuleDestroy closes the browser pool', async () => {
    await service.onModuleDestroy();
    expect(mockBrowserClose).toHaveBeenCalled();
  });
});

describe('WellfoundService job pages (Spec 10019)', () => {
  const DETAIL = readFixture('detail-5243535.2026-12-07.html');
  const CAPTURED_PAGES: Record<string, string> = {
    '5243570': readFixture('detail-5243570.2026-12-07.html'),
    '3429086': readFixture('detail-3429086.2026-12-07.html'),
    '5243535': DETAIL,
  };
  const gone = () => Object.assign(new Error('Request failed with status code 404'), { response: { status: 404 } });

  let clock = 0;
  let budget = new AbortController();
  let inFlight = 0;
  let maxInFlight = 0;
  let detailFetched: string[] = [];

  /** Serve the list pages from `list` and each job page from `detail`; record job-page ids in order. */
  const serve = (
    list: Record<string, Reply>,
    detail: (id: string, config?: { signal?: AbortSignal }) => Promise<unknown> = async () => ({ status: 200, data: DETAIL }),
  ) => {
    mockGet.mockImplementation(async (url: string, config?: { signal?: AbortSignal }) => {
      if (url.startsWith(`${BASE}/jobs/`)) {
        const id = url.slice(`${BASE}/jobs/`.length).split('-')[0];
        detailFetched.push(id);
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
          await Promise.resolve();
          return await detail(id, config);
        } finally {
          inFlight--;
        }
      }
      const reply = list[url] ?? notFound();
      if (reply instanceof Error) throw reply;
      return reply;
    });
  };

  /** A feed page of `n` listings `l0`…; `posted(i)` sets each `liveStartAt` (epoch seconds). */
  const feedOf = (n: number, posted: (i: number) => number | null = () => 1796600000): Record<string, Reply> => {
    const listings = Array.from({ length: n }, (_, i) => `l${i}`);
    return {
      [`${BASE}/jobs`]: page({
        startups: [{ id: '1', listings }],
        listings: Object.fromEntries(listings.map((id, i) => [id, { liveStartAt: posted(i) }])),
      }),
    };
  };

  const scrape = (partial: Partial<ScraperInputDto> = {}) =>
    new WellfoundService().scrape(new ScraperInputDto({ resultsWanted: 30, ...partial } as ScraperInputDto));
  const complete = (jobs: JobPostDto[]) => jobs.filter((j) => j.descriptionComplete === true).map((j) => ids([j])[0]);

  beforeEach(() => {
    mockGet.mockReset();
    mockCreateHttpClient.mockImplementation(() => ({ get: mockGet, setHeaders: mockSetHeaders }));
    mockGetPage.mockReset();
    mockGetPage.mockRejectedValue(new Error('browser must not be used'));
    mockScrapeContext.mockReset();
    resetWellfoundDetailCache();
    clock = 0;
    wellfoundDetailRuntime.now = () => clock;
    budget = new AbortController();
    wellfoundDetailRuntime.budgetSignal = () => budget.signal;
    inFlight = 0;
    maxInFlight = 0;
    detailFetched = [];
    delete process.env.WELLFOUND_MAX_DETAIL_FETCHES;
    delete process.env[WELLFOUND_FETCH_MODE_ENV];
  });

  afterAll(() => {
    wellfoundDetailRuntime.now = () => Date.now();
    wellfoundDetailRuntime.budgetSignal = (ms) => AbortSignal.timeout(ms);
    delete process.env[WELLFOUND_FETCH_MODE_ENV];
  });

  it('declares one request at a time, 3 s apart, and keeps that floor between location calls', () => {
    const manifest = Reflect.getMetadata(SOURCE_PLUGIN_METADATA, WellfoundService);
    expect(WELLFOUND_CRAWL_POLICY).toEqual({ maxConcurrentPerHost: 1, minIntervalMs: 3000 });
    expect(manifest.crawl).toBe(WELLFOUND_CRAWL_POLICY);
    expect(manifest.minRequestIntervalMs).toBe(WELLFOUND_MIN_INTERVAL_MS);
  });

  it('the captured feed has no description; its job pages give the full text', async () => {
    const list = { [`${BASE}/jobs`]: { status: 200, data: htmlPage(loadJsonFixture('jobs-feed.2026-12-07.json')) } };
    serve(list, async (id) => {
      if (!CAPTURED_PAGES[id]) throw gone();
      return { status: 200, data: CAPTURED_PAGES[id] };
    });

    const board = await scrape({ descriptionDepth: 'board' });
    expect(board.jobs).toHaveLength(6);
    for (const job of board.jobs) {
      expect(job.description).toBeNull();
      expect(job).not.toHaveProperty('descriptionComplete');
    }
    expect(detailFetched).toEqual([]);

    const result = await scrape();
    expect(detailFetched).toEqual(['5243570', '3429086', '5243535', '5243388', '5243469', '5243434']);
    expect(complete(result.jobs)).toEqual(['5243570', '3429086', '5243535']);
    const ora = result.jobs.find((j) => j.id === 'wellfound-5243535')!;
    expect(ora.description!.length).toBeGreaterThan(8000);
    expect(ora.description).toContain('About Ora');
    expect(ora.description).not.toContain('<p>');
    expect(result.jobs.find((j) => j.id === 'wellfound-5243434')!.description).toBeNull();
    expect(result.diagnostics).toBeUndefined();
  });

  it('fetches 25 job pages one at a time when descriptionDepth is unset', async () => {
    serve(feedOf(30));
    const result = await scrape();

    expect(result.jobs).toHaveLength(30);
    expect(detailFetched).toHaveLength(25);
    expect(maxInFlight).toBe(1);
    expect(result.diagnostics).toBeUndefined();
    expect(complete(result.jobs)).toHaveLength(25);
    const rest = result.jobs.filter((j) => j.descriptionComplete !== true);
    expect(rest).toHaveLength(5);
    for (const job of rest) {
      expect(job.description).toBeNull();
      expect(job).not.toHaveProperty('descriptionComplete');
    }
  });

  it('fetches the 25 newest, undated jobs last', async () => {
    // Even indexes undated; odd ones a day older as the index grows.
    serve(feedOf(30, (i) => (i % 2 ? 1796600000 - i * 86400 : null)));
    await scrape();

    const dated = Array.from({ length: 15 }, (_, k) => `l${2 * k + 1}`);
    const undated = Array.from({ length: 10 }, (_, k) => `l${2 * k}`);
    expect(detailFetched).toEqual([...dated, ...undated]);
  });

  it('builds the job page URL as /jobs/{id}-{slug} whatever WELLFOUND_JOB_URL_STYLE says', async () => {
    process.env.WELLFOUND_JOB_URL_STYLE = 'slug';
    try {
      serve(feedOf(1));
      const result = await scrape();
      expect(result.jobs[0].jobUrl).toBe(`${BASE}/jobs/software-engineer-l0`);
      expect(requestedUrls()).toContain(`${BASE}/jobs/l0-software-engineer-l0`);
      expect(complete(result.jobs)).toEqual(['l0']);
    } finally {
      delete process.env.WELLFOUND_JOB_URL_STYLE;
    }
  });

  it('board fetches no page but applies a cached detail', async () => {
    serve(feedOf(3));
    await scrape({ descriptionDepth: 'detail-25' });
    expect(detailFetched).toHaveLength(3);

    detailFetched = [];
    serve(feedOf(5));
    const result = await scrape({ descriptionDepth: 'board' });
    expect(detailFetched).toEqual([]);
    expect(complete(result.jobs)).toEqual(['l0', 'l1', 'l2']);
  });

  it('converts a detail per descriptionFormat', async () => {
    serve(feedOf(1));
    const html = await scrape({ descriptionFormat: DescriptionFormat.HTML });
    expect(html.jobs[0].description?.startsWith('<p><em>Ora | Full-Time')).toBe(true);

    const plain = await scrape({ descriptionFormat: DescriptionFormat.PLAIN });
    expect(plain.jobs[0].description).not.toMatch(/<[a-z]/i);
    expect(plain.jobs[0].descriptionComplete).toBe(true);
  });

  it('WELLFOUND_MAX_DETAIL_FETCHES=3 caps the fetches at 3', async () => {
    process.env.WELLFOUND_MAX_DETAIL_FETCHES = '3';
    serve(feedOf(30));
    const result = await scrape();
    expect(detailFetched).toHaveLength(3);
    expect(complete(result.jobs)).toHaveLength(3);
  });

  it('a second scrape fetches none of the cached 25 and up to 25 others', async () => {
    serve(feedOf(60));
    await scrape({ resultsWanted: 60 });
    const first = [...detailFetched];
    expect(first).toHaveLength(25);

    detailFetched = [];
    const result = await scrape({ resultsWanted: 60 });
    expect(detailFetched).toHaveLength(25);
    expect(detailFetched.filter((id) => first.includes(id))).toEqual([]);
    expect(complete(result.jobs)).toHaveLength(50);
  });

  it('stops at the time budget and returns every list job', async () => {
    serve(feedOf(30), async () => {
      clock += 10_000;
      return { status: 200, data: DETAIL };
    });
    const result = await scrape();

    expect(detailFetched).toHaveLength(Math.ceil(WELLFOUND_DETAIL_TIME_BUDGET_MS / 10_000));
    expect(result.jobs).toHaveLength(30);
    expect(complete(result.jobs)).toHaveLength(5);
    expect(result.diagnostics).toBeUndefined();
  });

  describe('and the search deadline (Spec 10024)', () => {
    const { runWithScrapeContext } = jest.requireActual('@ever-jobs/common') as typeof import('@ever-jobs/common');

    it('a near deadline gives a smaller time budget', async () => {
      const asked: number[] = [];
      wellfoundDetailRuntime.budgetSignal = (ms) => {
        asked.push(ms);
        return budget.signal;
      };
      serve(feedOf(30), async () => {
        clock += 10_000;
        return { status: 200, data: DETAIL };
      });
      clock = 1_000_000;
      const result = await runWithScrapeContext({ deadlineAt: clock + 25_000 }, () => scrape());

      expect(asked).toEqual([20_000]);
      expect(detailFetched).toHaveLength(2);
      expect(result.jobs).toHaveLength(30);
    });

    it('a deadline inside the margin fetches no page, and a cached detail still applies', async () => {
      serve(feedOf(3));
      await scrape();
      detailFetched = [];

      serve(feedOf(5));
      const result = await runWithScrapeContext({ deadlineAt: clock + 5_000 }, () => scrape());

      expect(detailFetched).toEqual([]);
      expect(result.jobs).toHaveLength(5);
      expect(complete(result.jobs)).toEqual(['l0', 'l1', 'l2']);
    });
  });

  it('cancels a job page still loading when the time budget ends, and returns every list job', async () => {
    serve(feedOf(30), (_id, config) => {
      if (detailFetched.length < 3) return Promise.resolve({ status: 200, data: DETAIL });
      // A page that never answers: only the budget signal ends it.
      const hung = new Promise((_, reject) => config?.signal?.addEventListener('abort', () => reject(new Error('canceled'))));
      budget.abort();
      return hung;
    });
    const result = await scrape();

    expect(detailFetched).toHaveLength(3);
    expect(result.jobs).toHaveLength(30);
    expect(complete(result.jobs)).toHaveLength(2);
    expect(result.diagnostics).toBeUndefined();
  });

  it('stops when the scrape is aborted', async () => {
    const controller = new AbortController();
    mockScrapeContext.mockReturnValue({ signal: controller.signal });
    serve(feedOf(30), async () => {
      if (detailFetched.length === 2) controller.abort();
      return { status: 200, data: DETAIL };
    });
    const result = await scrape();

    expect(detailFetched).toHaveLength(2);
    expect(result.jobs).toHaveLength(30);
  });

  it('a job page that is gone (404) keeps the list data and is not a failure', async () => {
    serve(feedOf(2), async (id) => {
      if (id === 'l0') throw gone();
      return { status: 200, data: DETAIL };
    });
    const result = await scrape();

    expect(complete(result.jobs)).toEqual(['l1']);
    expect(result.jobs[0].description).toBeNull();
    expect(result.diagnostics).toBeUndefined();
  });

  it('a 503 job page keeps the list data and reports fetch_error', async () => {
    serve(feedOf(3), async (id) => {
      if (id === 'l1') throw new Error('Request failed with status code 503');
      return { status: 200, data: DETAIL };
    });
    const result = await scrape();

    expect(result.jobs).toHaveLength(3);
    expect(result.jobs[1].description).toBeNull();
    expect(complete(result.jobs)).toEqual(['l0', 'l2']);
    expect(result.diagnostics?.reason).toBe('fetch_error');
    expect(result.diagnostics?.detail).toBe('1 of 3 detail fetches failed: Request failed with status code 503');
  });

  it('a challenge page reports blocked, stops the job pages and is not cached', async () => {
    const challenge = readFixture('interstitial.synthetic.html');
    serve(feedOf(3), async (id) => ({ status: 200, data: id === 'l1' ? challenge : DETAIL }));
    const result = await scrape();

    expect(detailFetched).toEqual(['l0', 'l1']);
    expect(result.diagnostics?.reason).toBe('blocked');
    expect(result.diagnostics?.detail).toBe(`1 of 2 detail fetches failed: ${BASE}/jobs/l1-software-engineer-l1 answered a challenge page`);
    expect(complete(result.jobs)).toEqual(['l0']);

    detailFetched = [];
    serve(feedOf(3));
    const again = await scrape();
    expect(detailFetched).toEqual(['l1', 'l2']);
    expect(complete(again.jobs)).toEqual(['l0', 'l1', 'l2']);
  });

  it('a page without a JSON-LD description that is no challenge reports unknown, goes on, and is not cached', async () => {
    serve(feedOf(3), async (id) => ({
      status: 200,
      data: id === 'l0' ? '<html><body><h1>We are updating this posting</h1></body></html>' : DETAIL,
    }));
    const result = await scrape();

    expect(detailFetched).toEqual(['l0', 'l1', 'l2']);
    expect(result.diagnostics?.reason).toBe('unknown');
    expect(result.diagnostics?.detail).toBe(`1 of 3 detail fetches failed: ${BASE}/jobs/l0-software-engineer-l0 has no JobPosting description`);
    expect(complete(result.jobs)).toEqual(['l1', 'l2']);

    detailFetched = [];
    serve(feedOf(3));
    await scrape();
    expect(detailFetched).toEqual(['l0']);
  });

  it.each([
    ['403', 403, 'blocked'],
    ['429', 429, 'fetch_error'],
  ])('a job page refused with %s stops the job pages after one request', async (_label, status, reason) => {
    serve(feedOf(5), async () => {
      throw Object.assign(new Error(`Request failed with status code ${status}`), { response: { status } });
    });
    const result = await scrape();

    expect(detailFetched).toEqual(['l0']);
    expect(result.jobs).toHaveLength(5);
    expect(complete(result.jobs)).toEqual([]);
    expect(result.diagnostics?.reason).toBe(reason);
    expect(result.diagnostics?.detail).toBe(`1 of 1 detail fetches failed: Request failed with status code ${status}`);
  });

  it('a description cut at the 50,000-character cap is not complete', async () => {
    const posting = { '@context': 'https://schema.org', '@type': 'JobPosting', title: 'Engineer', description: `<p>${'x'.repeat(60_000)}</p>` };
    serve(feedOf(1), async () => ({ status: 200, data: `<script type="application/ld+json">${JSON.stringify(posting)}</script>` }));
    const result = await scrape({ descriptionFormat: DescriptionFormat.HTML });

    expect(result.jobs[0].description).toHaveLength(50_000);
    expect(result.jobs[0].descriptionComplete).toBe(false);

    serve(feedOf(1));
    const cached = await scrape({ descriptionDepth: 'board', descriptionFormat: DescriptionFormat.HTML });
    expect(cached.jobs[0].descriptionComplete).toBe(false);
  });

  it.each([
    ['403', 'blocked'],
    ['429', '429'],
  ])('fetches no job page after a list page was refused with %s', async (status, named) => {
    serve({
      [`${BASE}/role/software-engineer`]: page({ pageCount: 2, startups: [{ id: '1', listings: ['a'] }] }),
      [`${BASE}/role/software-engineer?page=2`]: new Error(`Request failed with status code ${status}`),
    });
    const result = await scrape({ searchTerm: 'software engineer' });

    expect(ids(result.jobs)).toEqual(['a']);
    expect(detailFetched).toEqual([]);
    expect(result.diagnostics?.reason).toBe('partial');
    expect(result.diagnostics?.detail).toContain(named);
  });

  it('applies a cached detail after a list page was refused, without a job-page request', async () => {
    serve({ [`${BASE}/role/software-engineer`]: page({ pageCount: 1, startups: [{ id: '1', listings: ['a'] }] }) });
    await scrape({ searchTerm: 'software engineer' });
    expect(detailFetched).toEqual(['a']);

    detailFetched = [];
    serve({
      [`${BASE}/role/software-engineer`]: page({ pageCount: 2, startups: [{ id: '1', listings: ['a'] }] }),
      [`${BASE}/role/software-engineer?page=2`]: new Error('Request failed with status code 429'),
    });
    const result = await scrape({ searchTerm: 'software engineer' });

    expect(detailFetched).toEqual([]);
    expect(complete(result.jobs)).toEqual(['a']);
    expect(result.diagnostics?.reason).toBe('partial');
  });

  it('reads emails from the fetched description', async () => {
    const posting = { '@context': 'https://schema.org', '@type': 'JobPosting', title: 'Engineer', description: '<p>Questions: jobs@acme.test</p>' };
    serve(feedOf(1), async () => ({ status: 200, data: `<script type="application/ld+json">${JSON.stringify(posting)}</script>` }));
    const result = await scrape();

    expect(result.jobs[0].descriptionComplete).toBe(true);
    expect(result.jobs[0].emails).toEqual(['jobs@acme.test']);
  });

  it('a list failure on page 2 is reported over a detail failure', async () => {
    serve(
      {
        [`${BASE}/role/software-engineer`]: page({ pageCount: 2, startups: [{ id: '1', listings: ['a'] }] }),
        [`${BASE}/role/software-engineer?page=2`]: new Error('Request failed with status code 503'),
      },
      async () => {
        throw new Error('Request failed with status code 503');
      },
    );
    const result = await scrape({ searchTerm: 'software engineer' });

    expect(ids(result.jobs)).toEqual(['a']);
    expect(detailFetched).toEqual(['a']);
    expect(result.diagnostics?.reason).toBe('partial');
    expect(result.diagnostics?.detail).toContain('stopped at page 2');
  });

  it('fetches the job pages over HTTP in browser fetch mode', async () => {
    process.env[WELLFOUND_FETCH_MODE_ENV] = 'browser';
    const nd = landingPayload({ startups: [{ id: '1', listings: ['b0', 'b1'] }] });
    const context = { close: jest.fn().mockResolvedValue(undefined) };
    const fake = {
      goto: jest.fn(async () => ({ status: () => 200 })),
      evaluate: jest.fn(async () => JSON.stringify(nd)),
      content: jest.fn(async () => ''),
      close: jest.fn().mockResolvedValue(undefined),
      context: () => context,
    };
    mockGetPage.mockReset();
    mockGetPage.mockResolvedValue(fake);
    serve({});

    const result = await scrape({ searchTerm: 'software engineer' });

    expect(fake.goto).toHaveBeenCalledTimes(1);
    expect(detailFetched).toEqual(['b0', 'b1']);
    expect(complete(result.jobs)).toEqual(['b0', 'b1']);
    expect(mockCreateHttpClient.mock.calls[0][0].allowedRedirectHosts).toEqual(['wellfound.com']);
  });

  it('department still comes from primaryRoleTitle on a captured landing page', async () => {
    const nd = loadJsonFixture('role-location.p1.2026-12-07.json');
    serve({ [`${BASE}/role/l/software-engineer/san-francisco`]: { status: 200, data: htmlPage(nd) } });
    const result = await scrape({ searchTerm: 'software engineer', location: 'San Francisco, CA', resultsWanted: 12, descriptionDepth: 'board' });

    expect(result.jobs).toHaveLength(12);
    expect(result.jobs.map((j) => j.department)).toEqual([
      'Software Engineer', 'Software Engineer', 'Engineering Manager', ...Array(9).fill('Software Engineer'),
    ]);
    for (const job of result.jobs) expect(job.description).toBeNull();
  });
});
