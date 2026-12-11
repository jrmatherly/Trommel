import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';

const mockRequest = jest.fn();
const mockScrapeContext = jest.fn();
const mockCreateHttpClient = jest.fn();

jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: (...args: unknown[]) => {
    mockCreateHttpClient(...args);
    return { get: mockRequest, post: mockRequest, setHeaders: jest.fn() };
  },
  getScrapeContext: () => mockScrapeContext(),
  BrowserPool: {
    getPage: jest.fn().mockRejectedValue(new Error('no browser in unit tests')),
    navigate: jest.fn(),
    isBrowserAvailable: jest.fn().mockResolvedValue(false),
  },
}));

import { BrowserPool } from '@ever-jobs/common';
import { DescriptionFormat, JobPostDto, ScraperInputDto } from '@ever-jobs/models';
import { DiceService } from '../src/dice.service';
import { DICE_API_URL, DICE_DETAIL_TIME_BUDGET_MS } from '../src/dice.constants';
import { diceDetailRuntime, resetDiceDetailCache } from '../src/dice.detail';
import { dicePostingFingerprint } from '../src/dice.fingerprint';
import type { DiceApiJob, DiceApiResponse } from '../src/dice.types';

const fixture = (name: string): string => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

const DETAIL = fixture('detail-89a13bad.2026-12-07.html');
const CHALLENGE = fixture('challenge.synthetic.html');
const TEMPLATE = (JSON.parse(fixture('search-fields.2026-12-07.json')) as DiceApiResponse).data[0];

const DETAIL_PREFIX = 'https://www.dice.com/job-detail/';

/** `n` search jobs built from a captured one, `g<i>` as guid; `posted(i)` sets each date. */
const apiJobs = (n: number, posted: (i: number) => string | undefined = (i) => `2026-12-0${1 + (i % 7)}T00:00:00Z`) =>
  Array.from({ length: n }, (_, i): DiceApiJob => ({
    ...TEMPLATE,
    // Distinct accounts: otherwise every built job is an exact copy and folds (Spec 10043).
    clientBrandId: `brand${i}`,
    id: `id${i}`,
    jobId: `id${i}`,
    guid: `g${i}`,
    detailsPageUrl: `${DETAIL_PREFIX}g${i}`,
    postedDate: posted(i),
    modifiedDate: undefined,
  }));

/** `n` search jobs posted the same day, so their pages are fetched in board order. */
const sameDay = (n: number) => apiJobs(n, () => '2026-12-01T00:00:00Z');

/** A job page whose only content is a JSON-LD JobPosting with `description`. */
const ldPage = (description: string): string =>
  `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'JobPosting', title: 'Engineer', description })}</script>`;

let clock = 0;
let budget = new AbortController();
let inFlight = 0;
let maxInFlight = 0;
let detailFetched: string[] = [];

/** Serve `jobs` from the search API and `page(url)` for each job page. */
const serve = (
  jobs: DiceApiJob[],
  page: (url: string, config?: { signal?: AbortSignal }) => Promise<unknown> = async () => ({ data: DETAIL }),
) => {
  mockRequest.mockImplementation(async (url: string, config?: { signal?: AbortSignal }) => {
    if (url.startsWith(DICE_API_URL)) {
      return { data: { data: new URL(url).searchParams.get('page') === '1' ? jobs : [] } };
    }
    detailFetched.push(url.slice(DETAIL_PREFIX.length));
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await Promise.resolve();
      return await page(url, config);
    } finally {
      inFlight--;
    }
  });
};

const scrape = (input: Partial<ScraperInputDto> = {}) =>
  new DiceService().scrape(new ScraperInputDto({ searchTerm: 'software engineer', resultsWanted: 30, ...input } as never));

const complete = (jobs: JobPostDto[]) => jobs.filter((j) => j.descriptionComplete === true).map((j) => j.id);

beforeEach(() => {
  mockRequest.mockReset();
  mockCreateHttpClient.mockReset();
  mockScrapeContext.mockReset();
  resetDiceDetailCache();
  clock = 0;
  diceDetailRuntime.now = () => clock;
  budget = new AbortController();
  diceDetailRuntime.budgetSignal = () => budget.signal;
  inFlight = 0;
  maxInFlight = 0;
  detailFetched = [];
  delete process.env.DICE_MAX_DETAIL_FETCHES;
  delete process.env.DICE_SEND_EXPIRES_AT;
});

afterAll(() => {
  diceDetailRuntime.now = () => Date.now();
  diceDetailRuntime.budgetSignal = (ms) => AbortSignal.timeout(ms);
});

// SEC-19: a failed request must stay distinguishable from an empty board.
describe('DiceService failure diagnostics', () => {
  it('dice: a request that fails with a 503 is reported as one diagnostic, not as an empty board', async () => {
    mockRequest.mockRejectedValue(new Error('Request failed with status code 503'));

    const result = await new DiceService().scrape(new ScraperInputDto({ searchTerm: 'engineer' } as never));

    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('fetch_error');
    expect(result.diagnostics?.detail).toContain('503');
  });

  it('skips the browser step when there is no browser (Spec 10040)', async () => {
    mockRequest.mockRejectedValue(new Error('Request failed with status code 503'));
    (BrowserPool.getPage as jest.Mock).mockClear();

    const result = await new DiceService().scrape(new ScraperInputDto({ searchTerm: 'engineer' } as never));

    expect(BrowserPool.getPage).not.toHaveBeenCalled();
    expect(result.diagnostics?.reason).toBe('fetch_error');
  });
});

describe('DiceService detail phase', () => {
  it('fetches 25 job pages one at a time when descriptionDepth is unset', async () => {
    serve(apiJobs(30));
    const result = await scrape();

    expect(result.jobs).toHaveLength(30);
    expect(detailFetched).toHaveLength(25);
    expect(maxInFlight).toBe(1);
    expect(result.diagnostics).toBeUndefined();
    const full = result.jobs.filter((j) => j.descriptionComplete === true);
    expect(full).toHaveLength(25);
    expect(full[0].description?.length).toBeGreaterThan(4000);
    expect(full[0].description).toContain('Software Engineer II');
    expect(full[0].description).not.toContain('<div');
    const rest = result.jobs.filter((j) => j.descriptionComplete !== true);
    expect(rest).toHaveLength(5);
    for (const job of rest) {
      expect(job.descriptionComplete).toBe(false);
      expect(job.description).toHaveLength(500);
    }
    for (const job of result.jobs) expect(job.skills).toEqual([]);
  });

  it('fetches the 25 newest, undated jobs last', async () => {
    // Even indexes undated; odd ones dated, older as the index grows.
    const posted = (i: number) => (i % 2 ? new Date(Date.UTC(2026, 11, 7) - i * 3_600_000).toISOString() : undefined);
    serve(apiJobs(30, posted));
    await scrape();

    const dated = Array.from({ length: 15 }, (_, k) => `g${2 * k + 1}`);
    const undated = Array.from({ length: 10 }, (_, k) => `g${2 * k}`);
    expect(detailFetched).toEqual([...dated, ...undated]);
  });

  it('board fetches no page but applies a cached detail', async () => {
    serve(apiJobs(3));
    await scrape({ descriptionDepth: 'detail-25', resultsWanted: 3 });
    expect(detailFetched).toHaveLength(3);

    detailFetched = [];
    serve(apiJobs(5));
    const result = await scrape({ descriptionDepth: 'board', resultsWanted: 5 });
    expect(detailFetched).toEqual([]);
    expect(complete(result.jobs)).toEqual(['dice-id0', 'dice-id1', 'dice-id2']);
  });

  it('converts a detail per descriptionFormat', async () => {
    serve(apiJobs(1));
    const html = await scrape({ resultsWanted: 1, descriptionFormat: DescriptionFormat.HTML });
    expect(html.jobs[0].description?.startsWith('<img src=""><br /><br /><div')).toBe(true);

    const plain = await scrape({ resultsWanted: 1, descriptionFormat: DescriptionFormat.PLAIN });
    expect(plain.jobs[0].description).not.toMatch(/<[a-z]/i);
    expect(plain.jobs[0].descriptionComplete).toBe(true);
  });

  it('DICE_MAX_DETAIL_FETCHES=3 caps the fetches at 3', async () => {
    process.env.DICE_MAX_DETAIL_FETCHES = '3';
    serve(apiJobs(30));
    const result = await scrape();
    expect(detailFetched).toHaveLength(3);
    expect(complete(result.jobs)).toHaveLength(3);
  });

  it('a second scrape fetches none of the cached 25 and up to 25 others', async () => {
    const jobs = apiJobs(60);
    serve(jobs);
    await scrape({ resultsWanted: 60 });
    const first = [...detailFetched];
    expect(first).toHaveLength(25);

    detailFetched = [];
    const result = await scrape({ resultsWanted: 60 });
    expect(detailFetched).toHaveLength(25);
    expect(detailFetched.filter((g) => first.includes(g))).toEqual([]);
    expect(complete(result.jobs)).toHaveLength(50);
  });

  it('stops at the time budget and returns every list job', async () => {
    serve(apiJobs(30), async () => {
      clock += 10_000;
      return { data: DETAIL };
    });
    const result = await scrape();

    expect(detailFetched).toHaveLength(Math.ceil(DICE_DETAIL_TIME_BUDGET_MS / 10_000));
    expect(result.jobs).toHaveLength(30);
    expect(complete(result.jobs)).toHaveLength(5);
    expect(result.diagnostics).toBeUndefined();
  });

  describe('and the search deadline (Spec 10024)', () => {
    const { runWithScrapeContext } = jest.requireActual('@ever-jobs/common') as typeof import('@ever-jobs/common');

    it('a near deadline gives a smaller time budget', async () => {
      const asked: number[] = [];
      diceDetailRuntime.budgetSignal = (ms) => {
        asked.push(ms);
        return budget.signal;
      };
      serve(apiJobs(30), async () => {
        clock += 10_000;
        return { data: DETAIL };
      });
      clock = 1_000_000;
      const result = await runWithScrapeContext({ deadlineAt: clock + 25_000 }, () => scrape());

      expect(asked).toEqual([20_000]);
      expect(detailFetched).toHaveLength(2);
      expect(result.jobs).toHaveLength(30);
    });

    it('a deadline inside the margin fetches no page, and a cached detail still applies', async () => {
      serve(apiJobs(3));
      await scrape({ resultsWanted: 3 });
      detailFetched = [];

      serve(apiJobs(5));
      const result = await runWithScrapeContext({ deadlineAt: clock + 5_000 }, () => scrape({ resultsWanted: 5 }));

      expect(detailFetched).toEqual([]);
      expect(result.jobs).toHaveLength(5);
      expect(complete(result.jobs)).toEqual(['dice-id0', 'dice-id1', 'dice-id2']);
    });
  });

  it('cancels a job page still loading when the time budget ends, and returns every list job', async () => {
    serve(apiJobs(30), (_url, config) => {
      if (detailFetched.length < 3) return Promise.resolve({ data: DETAIL });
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

  it('keeps board order among jobs posted at the same time', async () => {
    serve(apiJobs(4, (i) => (i < 2 ? '2026-12-01T00:00:00Z' : '2026-12-05T00:00:00Z')));
    await scrape({ resultsWanted: 4 });
    expect(detailFetched).toEqual(['g2', 'g3', 'g0', 'g1']);
  });

  it('a job page that is gone (404) keeps the summary and is not a failure', async () => {
    serve(apiJobs(2), async (url) => {
      if (url.endsWith('/g0')) throw Object.assign(new Error('Request failed with status code 404'), { response: { status: 404 } });
      return { data: DETAIL };
    });
    const result = await scrape({ resultsWanted: 2 });

    expect(complete(result.jobs)).toEqual(['dice-id1']);
    expect(result.jobs.find((j) => j.id === 'dice-id0')?.descriptionComplete).toBe(false);
    expect(result.diagnostics).toBeUndefined();
  });

  it('stops when the scrape is aborted', async () => {
    const controller = new AbortController();
    mockScrapeContext.mockReturnValue({ signal: controller.signal });
    serve(apiJobs(30), async () => {
      if (detailFetched.length === 2) controller.abort();
      return { data: DETAIL };
    });
    const result = await scrape();

    expect(detailFetched).toHaveLength(2);
    expect(result.jobs).toHaveLength(30);
  });

  it('a 503 job page keeps the summary and reports fetch_error', async () => {
    serve(apiJobs(3), async (url) => {
      if (url.endsWith('/g1')) throw new Error('Request failed with status code 503');
      return { data: DETAIL };
    });
    const result = await scrape({ resultsWanted: 3 });

    expect(result.jobs).toHaveLength(3);
    const failed = result.jobs.find((j) => j.id === 'dice-id1');
    expect(failed?.description).toHaveLength(500);
    expect(failed?.descriptionComplete).toBe(false);
    expect(complete(result.jobs)).toHaveLength(2);
    expect(result.diagnostics?.reason).toBe('fetch_error');
    expect(result.diagnostics?.detail).toBe('1 of 3 detail fetches failed: Request failed with status code 503');
  });

  it('a challenge page reports blocked, stops the job pages and is not cached', async () => {
    serve(sameDay(3), async (url) => ({ data: url.endsWith('/g1') ? CHALLENGE : DETAIL }));
    const result = await scrape({ resultsWanted: 3 });

    expect(detailFetched).toEqual(['g0', 'g1']);
    expect(result.diagnostics?.reason).toBe('blocked');
    expect(result.diagnostics?.detail).toBe(`1 of 2 detail fetches failed: ${DETAIL_PREFIX}g1 answered a challenge page`);
    expect(complete(result.jobs)).toEqual(['dice-id0']);

    detailFetched = [];
    serve(sameDay(3));
    const again = await scrape({ resultsWanted: 3 });
    expect(detailFetched).toEqual(['g1', 'g2']);
    expect(complete(again.jobs)).toEqual(['dice-id0', 'dice-id1', 'dice-id2']);
  });

  // A Cloudflare-fronted page loads `/cdn-cgi/challenge-platform/scripts/jsd/` without being a challenge.
  it('a page without a JSON-LD description that is no challenge reports unknown, goes on, and is not cached', async () => {
    serve(sameDay(3), async (url) => ({
      data: url.endsWith('/g0') ? '<html><head><script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></head><body><h1>We are updating this posting</h1></body></html>' : DETAIL,
    }));
    const result = await scrape({ resultsWanted: 3 });

    expect(detailFetched).toEqual(['g0', 'g1', 'g2']);
    expect(result.diagnostics?.reason).toBe('unknown');
    expect(result.diagnostics?.detail).toBe(`1 of 3 detail fetches failed: ${DETAIL_PREFIX}g0 has no JobPosting description`);
    expect(complete(result.jobs)).toEqual(['dice-id1', 'dice-id2']);

    detailFetched = [];
    serve(sameDay(3));
    await scrape({ resultsWanted: 3 });
    expect(detailFetched).toEqual(['g0']);
  });

  it.each([
    ['403', 403, 'blocked'],
    ['429', 429, 'fetch_error'],
  ])('a job page refused with %s stops the job pages after one request', async (_label, status, reason) => {
    serve(sameDay(5), async () => {
      throw Object.assign(new Error(`Request failed with status code ${status}`), { response: { status } });
    });
    const result = await scrape({ resultsWanted: 5 });

    expect(detailFetched).toEqual(['g0']);
    expect(result.jobs).toHaveLength(5);
    expect(complete(result.jobs)).toEqual([]);
    expect(result.diagnostics?.reason).toBe(reason);
    expect(result.diagnostics?.detail).toBe(`1 of 1 detail fetches failed: Request failed with status code ${status}`);
  });

  it('asks the job page for text and pins its redirects to dice.com', async () => {
    serve(apiJobs(1));
    await scrape({ resultsWanted: 1 });

    const pageCall = mockRequest.mock.calls.find(([url]) => String(url).startsWith(DETAIL_PREFIX));
    expect(pageCall?.[1]).toMatchObject({ responseType: 'text' });
    expect(mockCreateHttpClient.mock.calls.map(([options]) => options.allowedRedirectHosts)).toContainEqual(['dice.com']);
  });

  it('reads emails from the fetched description', async () => {
    serve(apiJobs(1), async () => ({ data: ldPage('<p>Questions: jobs@acme.test</p>') }));
    const result = await scrape({ resultsWanted: 1 });

    expect(result.jobs[0].descriptionComplete).toBe(true);
    expect(result.jobs[0].emails).toEqual(['jobs@acme.test']);
  });

  it('a description cut at the 50,000-character cap is not complete', async () => {
    serve(apiJobs(1), async () => ({ data: ldPage(`<p>${'x'.repeat(60_000)}</p>`) }));
    const result = await scrape({ resultsWanted: 1, descriptionFormat: DescriptionFormat.HTML });

    expect(result.jobs[0].description).toHaveLength(50_000);
    expect(result.jobs[0].descriptionComplete).toBe(false);

    serve(apiJobs(1));
    const cached = await scrape({ resultsWanted: 1, descriptionDepth: 'board', descriptionFormat: DescriptionFormat.HTML });
    expect(cached.jobs[0].descriptionComplete).toBe(false);
  });
});

describe('DiceService expiresAt (Spec 10029)', () => {
  const EXPIRES = '2027-01-08T00:15:14.000Z';
  const withExpiry = (jobs: JobPostDto[]) => jobs.filter((j) => 'expiresAt' in j).map((j) => j.id);

  it('sends expiresAt when DICE_SEND_EXPIRES_AT is unset (Spec 10064: on by default)', async () => {
    process.env.DICE_MAX_DETAIL_FETCHES = '2';
    serve(sameDay(3));
    const result = await scrape({ resultsWanted: 3 });
    expect(withExpiry(result.jobs)).toHaveLength(2);
  });

  it('sends the page validThrough on fetched jobs only when on', async () => {
    process.env.DICE_SEND_EXPIRES_AT = 'true';
    process.env.DICE_MAX_DETAIL_FETCHES = '2';
    serve(sameDay(3));
    const result = await scrape({ resultsWanted: 3 });
    expect(withExpiry(result.jobs)).toEqual(['dice-id0', 'dice-id1']);
    expect(result.jobs[0].expiresAt).toBe(EXPIRES);
  });

  it('a cache hit carries it, also for a detail cached while off', async () => {
    process.env.DICE_SEND_EXPIRES_AT = 'false';
    serve(apiJobs(2));
    await scrape({ resultsWanted: 2 });

    process.env.DICE_SEND_EXPIRES_AT = 'true';
    detailFetched = [];
    const result = await scrape({ descriptionDepth: 'board', resultsWanted: 2 });
    expect(detailFetched).toEqual([]);
    expect(result.jobs.map((j) => j.expiresAt)).toEqual([EXPIRES, EXPIRES]);
  });

  it('DICE_SEND_EXPIRES_AT=false sends none from a cached detail', async () => {
    process.env.DICE_SEND_EXPIRES_AT = 'true';
    serve(apiJobs(2));
    await scrape({ resultsWanted: 2 });

    process.env.DICE_SEND_EXPIRES_AT = 'false';
    const result = await scrape({ descriptionDepth: 'board', resultsWanted: 2 });
    expect(complete(result.jobs)).toHaveLength(2);
    expect(withExpiry(result.jobs)).toEqual([]);
  });

  it('a page without validThrough gives no expiresAt', async () => {
    process.env.DICE_SEND_EXPIRES_AT = 'true';
    serve(apiJobs(1), async () => ({ data: ldPage('<p>A full description of the role.</p>') }));
    const result = await scrape({ resultsWanted: 1 });
    expect(complete(result.jobs)).toEqual(['dice-id0']);
    expect(withExpiry(result.jobs)).toEqual([]);
  });
});

// Spec 10043 — exact copies within one scrape fold into one job, and each job
// carries a versioned fingerprint of its search-API fields for Assay.
describe('DiceService copies and postingFingerprint (Spec 10043)', () => {
  const COPIES = (JSON.parse(fixture('search-copies.2026-12-08.json')) as DiceApiResponse).data;
  const GENESIS = COPIES.filter((j) => j.companyName === 'Genesis10');
  const savedFold = process.env.DICE_FOLD_COPIES;
  afterEach(() => {
    if (savedFold === undefined) delete process.env.DICE_FOLD_COPIES;
    else process.env.DICE_FOLD_COPIES = savedFold;
  });

  it('folds the six Genesis10 copies into one job with vacancyCount 6, and keeps sibling roles apart', async () => {
    serve(COPIES);
    const { jobs } = await scrape({ descriptionDepth: 'board' });
    expect(jobs).toHaveLength(COPIES.length - 5);
    const folded = jobs.filter((j) => j.companyName === 'Genesis10');
    expect(folded).toHaveLength(1);
    expect(folded[0].vacancyCount).toBe(6);
    expect(jobs.filter((j) => j.companyName !== 'Genesis10').every((j) => j.vacancyCount == null)).toBe(true);
  });

  it('keeps the same id whatever order the API returns the copies in', async () => {
    // The rule: earliest postedDate, then the smallest id among those.
    const earliest = [...GENESIS].map((j) => j.postedDate ?? '').sort()[0];
    const smallest = GENESIS.filter((j) => j.postedDate === earliest).map((j) => j.id).sort()[0];
    serve(COPIES);
    const first = (await scrape({ descriptionDepth: 'board' })).jobs.find((j) => j.companyName === 'Genesis10');
    serve([...COPIES].reverse());
    const second = (await scrape({ descriptionDepth: 'board' })).jobs.find((j) => j.companyName === 'Genesis10');
    expect(first?.id).toBe(`dice-${smallest}`);
    expect(second?.id).toBe(first?.id);
  });

  it('sends a v1 fingerprint that ignores case and spacing and survives the detail phase', async () => {
    serve(COPIES);
    const { jobs } = await scrape({ descriptionDepth: 'detail-25' });
    for (const job of jobs) expect(job.postingFingerprint).toMatch(/^v1:[0-9a-f]{64}$/);
    const loud = { ...GENESIS[0], title: `  ${GENESIS[0].title.toUpperCase()}  ` };
    expect(dicePostingFingerprint(loud)).toBe(dicePostingFingerprint(GENESIS[0]));
    const folded = jobs.find((j) => j.companyName === 'Genesis10');
    expect(folded?.postingFingerprint).toBe(dicePostingFingerprint(GENESIS[0]));
    expect(folded?.descriptionComplete).toBe(true);
  });

  it('fetches one job page per folded job', async () => {
    serve(COPIES);
    await scrape({ descriptionDepth: 'detail-25' });
    expect(detailFetched).toHaveLength(COPIES.length - 5);
  });

  it('still returns resultsWanted jobs when copies fold on the first page', async () => {
    const page1 = [...GENESIS, ...apiJobs(14).map((j, i) => ({ ...j, id: `p1-${i}`, guid: `p1g${i}`, title: `Role ${i}` }))];
    const page2 = apiJobs(20).map((j, i) => ({ ...j, id: `p2-${i}`, guid: `p2g${i}`, title: `Other ${i}` }));
    mockRequest.mockImplementation(async (url: string) => {
      const page = new URL(url).searchParams.get('page');
      return { data: { data: page === '1' ? page1 : page === '2' ? page2 : [] } };
    });
    const { jobs } = await scrape({ descriptionDepth: 'board', resultsWanted: 20 });
    expect(jobs).toHaveLength(20);
  });

  it('DICE_FOLD_COPIES=false keeps every copy and sends no fingerprint', async () => {
    process.env.DICE_FOLD_COPIES = 'false';
    serve(COPIES);
    const { jobs } = await scrape({ descriptionDepth: 'board' });
    expect(jobs).toHaveLength(COPIES.length);
    expect(jobs.every((j) => j.postingFingerprint === undefined && j.vacancyCount == null)).toBe(true);
  });
});
