import { ScrapeDiagnostics } from '@ever-jobs/models';
import { DETAIL_DEADLINE_MARGIN_MS, runDetailPhase, runWithScrapeContext, type DetailPhaseOptions } from '../src/http/crawl';
import { newestFirst, statusOf } from '../src/http/crawl/detail-phase';

interface Job {
  id: string;
  datePosted?: string | null;
  url?: string;
  detail?: string;
}
interface Target {
  job: Job;
  key: string;
}

const httpError = (status: number): Error =>
  Object.assign(new Error(`Request failed with status code ${status}`), { response: { status } });

/** Pages by URL: a string is the HTML; an Error is thrown. */
type Pages = Record<string, string | Error>;

function setup(jobs: Job[], pages: Pages, overrides: Partial<DetailPhaseOptions<Target, string>> = {}) {
  let clock = 0;
  const budgetController = new AbortController();
  const fetched: string[] = [];
  const signals: unknown[] = [];
  const store = new Map<string, string>();
  const logged: string[] = [];
  const budget = jest.fn(() => 10);
  const options: DetailPhaseOptions<Target, string> = {
    label: 'Test',
    logger: { log: (message) => logged.push(message) },
    client: {
      get: (async (url: string, config?: { signal?: AbortSignal }) => {
        fetched.push(url);
        signals.push(config?.signal);
        const page = pages[url];
        if (page instanceof Error) throw page;
        return { data: page ?? '' };
      }) as never,
    },
    targets: jobs.map((job) => ({ job, key: job.id })),
    urlOf: (target) => target.job.url,
    cache: { get: (key) => store.get(key), set: (key, detail) => void store.set(key, detail) },
    parse: (html) => /^ok:/.test(html) ? html.slice(3) : null,
    looksLikeChallenge: (html) => html === 'challenge',
    apply: (job, detail) => {
      job.detail = detail;
    },
    budget,
    maxTimeMs: 45_000,
    signal: undefined,
    runtime: { now: () => clock, budgetSignal: () => budgetController.signal },
    ...overrides,
  };
  return {
    options,
    fetched,
    signals,
    store,
    logged,
    budget,
    budgetController,
    tick: (ms: number) => {
      clock += ms;
    },
  };
}

const job = (id: string, datePosted?: string | null): Job => ({ id, datePosted, url: `https://x/${id}` });

describe('newestFirst', () => {
  it('sorts by datePosted, newest first; ties keep order; undated jobs last in order', () => {
    const targets = [
      job('a', '2026-12-01'),
      job('b'),
      job('c', '2026-12-05'),
      job('d', 'not a date'),
      job('e', '2026-12-01'),
      job('f', null),
    ].map((j) => ({ job: j, key: j.id }));
    expect(newestFirst(targets).map((t) => t.key)).toEqual(['c', 'a', 'e', 'b', 'd', 'f']);
  });
});

describe('statusOf', () => {
  it('reads the response status, else the message, else undefined', () => {
    expect(statusOf({ response: { status: 410 } })).toBe(410);
    expect(statusOf(new Error('Request failed with status code 404'))).toBe(404);
    expect(statusOf(new Error('socket hang up'))).toBeUndefined();
    expect(statusOf(undefined)).toBeUndefined();
  });
});

describe('runDetailPhase (Spec 10048)', () => {
  it('applies cached details without fetching, and skips a target without a URL', async () => {
    const jobs = [job('a'), job('b'), { id: 'c' }];
    const t = setup(jobs, { 'https://x/b': 'ok:B' });
    t.store.set('a', 'A');
    t.store.set('c', 'C');

    expect(await runDetailPhase(t.options)).toBeUndefined();
    expect(t.fetched).toEqual(['https://x/b']);
    expect(jobs.map((j) => j.detail)).toEqual(['A', 'B', undefined]);
    expect(t.store.get('b')).toBe('B');
    expect(t.logged).toEqual(['Test details: 1 cached, 1 fetched, 0 failed (window 45000 ms)']);
  });

  it('fetches newest first by default, and in the given order with as-given', async () => {
    const jobs = [job('old', '2026-11-01'), job('new', '2026-12-01')];
    const pages = { 'https://x/old': 'ok:o', 'https://x/new': 'ok:n' };
    const byDate = setup(jobs, pages);
    await runDetailPhase(byDate.options);
    expect(byDate.fetched).toEqual(['https://x/new', 'https://x/old']);

    const asGiven = setup(jobs, pages, { order: 'as-given' });
    await runDetailPhase(asGiven.options);
    expect(asGiven.fetched).toEqual(['https://x/old', 'https://x/new']);
  });

  it('with fetchAllowed false serves the cache only and never reads the budget', async () => {
    const jobs = [job('a'), job('b')];
    const t = setup(jobs, { 'https://x/b': 'ok:B' }, { fetchAllowed: false });
    t.store.set('a', 'A');

    expect(await runDetailPhase(t.options)).toBeUndefined();
    expect(t.fetched).toEqual([]);
    expect(t.budget).not.toHaveBeenCalled();
    expect(jobs[0].detail).toBe('A');
    expect(t.logged).toEqual(['Test details: 1 cached, 0 fetched, 0 failed (window 45000 ms)']);
  });

  it('stops at the budget count, read once after the cache pass', async () => {
    const jobs = [job('a'), job('b'), job('c')];
    const t = setup(jobs, { 'https://x/a': 'ok:A', 'https://x/b': 'ok:B', 'https://x/c': 'ok:C' });
    t.budget.mockReturnValue(2);

    await runDetailPhase(t.options);
    expect(t.fetched).toEqual(['https://x/a', 'https://x/b']);
    expect(t.budget).toHaveBeenCalledTimes(1);
  });

  it('stops when the clock passes the time budget', async () => {
    const jobs = [job('a'), job('b'), job('c')];
    const t = setup(jobs, {});
    t.options.client = {
      get: (async (url: string) => {
        t.fetched.push(url);
        t.tick(30_000);
        return { data: 'ok:x' };
      }) as never,
    };

    await runDetailPhase(t.options);
    expect(t.fetched).toEqual(['https://x/a', 'https://x/b']);
    expect(t.logged).toEqual(['Test details: 0 cached, 2 fetched, 0 failed (window 45000 ms)']);
  });

  it('cuts the time budget to the search deadline and passes it to budgetSignal', async () => {
    const budgetSignal = jest.fn(() => new AbortController().signal);
    const t = setup([job('a')], { 'https://x/a': 'ok:A' });
    t.options.runtime = { now: () => 1_000, budgetSignal };

    await runWithScrapeContext({ deadlineAt: 1_000 + 20_000 }, () => runDetailPhase(t.options));
    expect(budgetSignal).toHaveBeenCalledWith(20_000 - DETAIL_DEADLINE_MARGIN_MS);
    expect(t.logged).toEqual([`Test details: 0 cached, 1 fetched, 0 failed (window ${20_000 - DETAIL_DEADLINE_MARGIN_MS} ms)`]);
  });

  it('passes the budget signal to each fetch; its abort stops the phase without counting a failure', async () => {
    const jobs = [job('a'), job('b'), job('c')];
    const t = setup(jobs, {});
    t.options.client = {
      get: (async (url: string, config?: { signal?: AbortSignal }) => {
        t.fetched.push(url);
        t.signals.push(config?.signal);
        if (url === 'https://x/b') {
          t.budgetController.abort();
          throw new Error('aborted');
        }
        return { data: 'ok:x' };
      }) as never,
    };

    expect(await runDetailPhase(t.options)).toBeUndefined();
    expect(t.fetched).toEqual(['https://x/a', 'https://x/b']);
    expect(t.signals).toEqual([t.budgetController.signal, t.budgetController.signal]);
    expect(t.logged).toEqual(['Test details: 0 cached, 2 fetched, 0 failed (window 45000 ms)']);
  });

  it("stops before fetching when the scrape's signal is aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const t = setup([job('a')], { 'https://x/a': 'ok:A' }, { signal: controller.signal });

    expect(await runDetailPhase(t.options)).toBeUndefined();
    expect(t.fetched).toEqual([]);
  });

  it('a challenge page is blocked and stops the phase', async () => {
    const jobs = [job('a'), job('b')];
    const t = setup(jobs, { 'https://x/a': 'challenge', 'https://x/b': 'ok:B' });

    const diagnostics = await runDetailPhase(t.options);
    expect(t.fetched).toEqual(['https://x/a']);
    expect(diagnostics).toEqual(
      new ScrapeDiagnostics('blocked', '1 of 1 detail fetches failed: https://x/a answered a challenge page'),
    );
  });

  it('a page that does not parse is unknown and the phase goes on', async () => {
    const jobs = [job('a'), job('b')];
    const t = setup(jobs, { 'https://x/a': '<html></html>', 'https://x/b': 'ok:B' });

    const diagnostics = await runDetailPhase(t.options);
    expect(t.fetched).toEqual(['https://x/a', 'https://x/b']);
    expect(jobs[1].detail).toBe('B');
    expect(diagnostics).toEqual(
      new ScrapeDiagnostics('unknown', '1 of 2 detail fetches failed: https://x/a has no JobPosting description'),
    );
    expect(t.logged).toEqual(['Test details: 0 cached, 2 fetched, 1 failed (window 45000 ms)']);
  });

  it('a refusal stops the phase and is the diagnostic', async () => {
    const jobs = [job('a'), job('b'), job('c')];
    const t = setup(jobs, { 'https://x/a': 'ok:A', 'https://x/b': httpError(429), 'https://x/c': 'ok:C' });

    const diagnostics = await runDetailPhase(t.options);
    expect(t.fetched).toEqual(['https://x/a', 'https://x/b']);
    expect(diagnostics?.reason).toBe('fetch_error');
    expect(diagnostics?.detail).toMatch(/^1 of 2 detail fetches failed: /);
  });

  it.each([404, 410])('a %i goes on and is not counted as failed', async (status) => {
    const jobs = [job('a'), job('b')];
    const t = setup(jobs, { 'https://x/a': httpError(status), 'https://x/b': 'ok:B' });

    expect(await runDetailPhase(t.options)).toBeUndefined();
    expect(t.fetched).toEqual(['https://x/a', 'https://x/b']);
    expect(t.logged).toEqual(['Test details: 0 cached, 2 fetched, 0 failed (window 45000 ms)']);
  });

  it('another error is counted and the phase goes on; the first failure is the diagnostic', async () => {
    const jobs = [job('a'), job('b'), job('c')];
    const t = setup(jobs, {
      'https://x/a': httpError(500),
      'https://x/b': '<html></html>',
      'https://x/c': 'ok:C',
    });

    const diagnostics = await runDetailPhase(t.options);
    expect(t.fetched).toHaveLength(3);
    expect(diagnostics?.reason).toBe('fetch_error');
    expect(diagnostics?.detail).toMatch(/^2 of 3 detail fetches failed: /);
    expect(diagnostics?.detail).not.toContain('no JobPosting description');
    expect(t.logged).toEqual(['Test details: 0 cached, 3 fetched, 2 failed (window 45000 ms)']);
  });
});
