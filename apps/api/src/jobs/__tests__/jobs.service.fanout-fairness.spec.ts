import 'reflect-metadata';
import {
  IScraper,
  JobPostDto,
  JobResponseDto,
  ScrapeDiagnostics,
  ScraperInputDto,
  Site,
  SourceDiagnosticDto,
} from '@ever-jobs/models';
import { HostLimiter, HostQueueWatcher, getScrapeContext } from '@ever-jobs/common';
import { CircuitBreakerInterceptor, CircuitBreakerService } from '@ever-jobs/plugin';
import { JobsService } from '../jobs.service';

/**
 * Spec 10008 §5.3 — a scrape whose requests only wait gives its worker back.
 * The paced sources go through a real `HostLimiter`; fake timers run its 1 s
 * pacing and the 250 ms park threshold in virtual time.
 */

const ENV_KEYS = ['EVER_JOBS_FANOUT_PARK_AFTER_MS', 'EVER_JOBS_FANOUT_MAX_STARTED'];
let savedEnv: Record<string, string | undefined>;
beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

type Logger = { log: jest.Mock; warn: jest.Mock; error: jest.Mock; debug: jest.Mock };
type TestService = Pick<JobsService, 'searchJobsWithDiagnostics'> & {
  logger: Logger;
  metrics: { scraperRequestsTotal: { inc: jest.Mock } };
};

function createService(
  entries: [Site, IScraper][],
  concurrency: number,
  config: Record<string, unknown> = {},
  circuitBreaker?: CircuitBreakerInterceptor,
): TestService {
  const bySite = new Map(entries);
  const service: any = Object.create(JobsService.prototype);
  service.logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
  service.registry = {
    size: bySite.size,
    siteForDomain: () => undefined,
    getScraper: (site: Site) => bySite.get(site),
    listSiteKeys: () => [...bySite.keys()],
    listAtsSites: () => [],
    listSources: () => [],
    getMetadata: (site: Site) => ({ site, name: String(site), category: 'company' }),
  };
  service.configService = {
    get: (key: string, def?: unknown) => {
      if (key in config) return config[key];
      if (key === 'retry') return { defaultRetries: 0, defaultDelayMs: 0, defaultBackoff: 'linear', perSource: {} };
      if (key === 'search.concurrency') return concurrency;
      if (key === 'search.deadlineMs') return 0;
      return def;
    },
  };
  service.metrics = {
    scraperDuration: { startTimer: () => () => undefined },
    scraperRequestsTotal: { inc: jest.fn() },
  };
  service.circuitBreaker = circuitBreaker;
  return service;
}

const SITES = Object.values(Site);
const LAYOUT_SITES = SITES.slice(0, 30);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Live scrapes, as the scrapers themselves see them. */
class Live {
  now = 0;
  peak = 0;
  async run<T>(fn: () => Promise<T>): Promise<T> {
    this.peak = Math.max(this.peak, ++this.now);
    try {
      return await fn();
    } finally {
      this.now--;
    }
  }
}

/**
 * 20 sources on one bucket paced at 1 s, then 10 on their own (T4's layout).
 * Returns when the fan-out resolves.
 */
interface LayoutOptions {
  config?: Record<string, unknown>;
  /** The caller's disconnect, by elapsed virtual ms. */
  cancelledAfterMs?: number;
  /** Jobs each source returns. */
  jobsEach?: number;
  breaker?: CircuitBreakerService;
  /** Paced sources catch their failure and resolve with a diagnostic, as many plugins do. */
  resolveFailures?: boolean;
}

async function runPacedLayout(concurrency: number, opts: LayoutOptions = {}) {
  const limiter = new HostLimiter();
  const live = new Live();
  const t0 = Date.now();
  const grants: number[] = [];
  const otherStarts: number[] = [];
  const starts: number[] = [];
  const finishes: number[] = [];
  const jobs = (): JobPostDto[] =>
    Array.from({ length: opts.jobsEach ?? 0 }, (_, j) => Object.assign(new JobPostDto(), { title: `t${j}`, jobUrl: `https://jobs.test/${j}` }));
  const entries: [Site, IScraper][] = LAYOUT_SITES.map((site, i) => [
    site,
    {
      scrape: () =>
        live.run(async () => {
          starts.push(Date.now() - t0);
          if (i < 20) {
            const ctx = getScrapeContext();
            const acquire = limiter.acquire('host:paced.test', {
              maxConcurrent: 1,
              minIntervalMs: 1000,
              jitterMs: 0,
              maxWaitMs: 0,
              adaptive: false,
              signal: ctx?.signal,
              watcher: ctx?.queueWatcher,
            });
            let release: () => void;
            try {
              release = await acquire;
            } catch (err) {
              if (!opts.resolveFailures) throw err;
              return new JobResponseDto([], new ScrapeDiagnostics('fetch_error', String(err)));
            }
            grants.push(Date.now() - t0);
            await sleep(10);
            release();
          } else {
            otherStarts.push(Date.now() - t0);
            await sleep(10);
          }
          finishes.push(Date.now() - t0);
          return new JobResponseDto(jobs());
        }),
    },
  ]);
  const breaker = opts.breaker && new CircuitBreakerInterceptor(opts.breaker, opts.breaker);
  const service = createService(entries, concurrency, opts.config, breaker);
  const caller = new AbortController();
  if (opts.cancelledAfterMs !== undefined) setTimeout(() => caller.abort(), opts.cancelledAfterMs);
  let doneAt = -1;
  const done = service
    .searchJobsWithDiagnostics(new ScraperInputDto({ siteType: LAYOUT_SITES }), { signal: caller.signal })
    .finally(() => (doneAt = Date.now() - t0));
  await jest.advanceTimersByTimeAsync(60_000);
  const result = await done;
  const statuses = service.metrics.scraperRequestsTotal.inc.mock.calls.map((c) => String(c[0].status));
  return { result, grants, otherStarts, starts, finishes, doneAt, statuses, live, service };
}

const parkLines = (service: TestService) =>
  service.logger.log.mock.calls.map((c) => String(c[0])).filter((line) => line.startsWith('Fan-out parked'));

describe('JobsService fan-out parking (Spec 10008 §5.3)', () => {
  describe('T4: a paced bucket no longer holds every worker', () => {
    it('with parking at 250 ms the 10 others start before the paced bucket\'s fifth grant', async () => {
      const { result, grants, otherStarts } = await runPacedLayout(4);

      expect(grants).toHaveLength(20);
      expect(otherStarts).toHaveLength(10);
      expect(Math.max(...otherStarts)).toBeLessThan(grants[4]);
      // Results stay in selection order, every source answered.
      expect(result.perSource.map((row: SourceDiagnosticDto) => row.site)).toEqual(LAYOUT_SITES);
      expect(result.perSource.every((row: SourceDiagnosticDto) => row.reason === "empty")).toBe(true);
    });

    it('with EVER_JOBS_FANOUT_PARK_AFTER_MS=0 the others wait for paced sources to free workers', async () => {
      process.env.EVER_JOBS_FANOUT_PARK_AFTER_MS = '0';
      const { grants, otherStarts, live, service } = await runPacedLayout(4);

      expect(Math.min(...otherStarts)).toBeGreaterThanOrEqual(grants[16]);
      expect(live.peak).toBe(4);
      expect(parkLines(service)).toEqual([]);
    });
  });

  describe('T6: the bounds', () => {
    it('live scrapes never pass the cap, and the end-of-search line reports the peak', async () => {
      const { live, service } = await runPacedLayout(4);

      // Default cap: 5 × 4.
      expect(live.peak).toBeLessThanOrEqual(20);
      const lines = parkLines(service);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain(`most started at once ${live.peak}`);
      expect(lines[0]).not.toContain('cap');
    });

    it('with EVER_JOBS_FANOUT_MAX_STARTED = concurrency + 2 at most 6 are live, and the line says the cap stopped a start', async () => {
      process.env.EVER_JOBS_FANOUT_MAX_STARTED = '6';
      const { result, live, service } = await runPacedLayout(4);

      expect(live.peak).toBe(6);
      expect(result.perSource).toHaveLength(30);
      expect(result.perSource.every((row: SourceDiagnosticDto) => row.reason === "empty")).toBe(true);
      expect(parkLines(service)[0]).toContain('the cap of 6');
    });
  });

  describe('T5: the per-scrape rule', () => {
    /** A scraper the test drives by hand: it reports through the context's watcher and settles on `finish`. */
    function manual() {
      const handle = {
        started: false,
        watcher: undefined as HostQueueWatcher | undefined,
        finish: () => undefined as void,
        scraper: {
          scrape: () =>
            new Promise<JobResponseDto>((resolve) => {
              handle.started = true;
              handle.watcher = getScrapeContext()?.queueWatcher;
              handle.finish = () => resolve(new JobResponseDto([]));
            }),
        } as IScraper,
      };
      return handle;
    }

    async function start(handles: ReturnType<typeof manual>[], concurrency: number) {
      const sites = SITES.slice(0, handles.length);
      const service = createService(
        handles.map((h, i) => [sites[i], h.scraper]),
        concurrency,
      );
      const done = service.searchJobsWithDiagnostics(new ScraperInputDto({ siteType: sites }));
      await jest.advanceTimersByTimeAsync(0);
      return { done, service };
    }

    it('a scrape with one request granted and one queued is not parked; with both queued it parks; one granted unparks it', async () => {
      const [a, b, c] = [manual(), manual(), manual()];
      const { done } = await start([a, b, c], 1);
      expect(a.watcher).toBeDefined();

      a.watcher!.granted(false);
      a.watcher!.queued();
      await jest.advanceTimersByTimeAsync(1000);
      expect(b.started).toBe(false);

      // The held slot is given back and requeued: both requests wait, so A parks.
      a.watcher!.released();
      a.watcher!.queued();
      await jest.advanceTimersByTimeAsync(249);
      expect(b.started).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      expect(b.started).toBe(true);

      // A is granted while B works: A is working again and the pool is full.
      a.watcher!.granted(true);
      b.finish();
      await jest.advanceTimersByTimeAsync(1000);
      expect(c.started).toBe(false);

      a.finish();
      await jest.advanceTimersByTimeAsync(0);
      expect(c.started).toBe(true);
      c.finish();
      await done;
    });

    it('a scrape whose only request is granted at once never parks', async () => {
      const [a, b] = [manual(), manual()];
      const { done, service } = await start([a, b], 1);

      a.watcher!.granted(false);
      await jest.advanceTimersByTimeAsync(5000);
      expect(b.started).toBe(false);

      a.watcher!.released();
      a.finish();
      await jest.advanceTimersByTimeAsync(0);
      expect(b.started).toBe(true);
      b.finish();
      await done;
      expect(parkLines(service)).toEqual([]);
    });

    it('a wait broken by a grant restarts the threshold', async () => {
      const [a, b] = [manual(), manual()];
      const { done } = await start([a, b], 1);

      a.watcher!.queued();
      await jest.advanceTimersByTimeAsync(200);
      a.watcher!.granted(true);
      a.watcher!.released();
      a.watcher!.queued();
      await jest.advanceTimersByTimeAsync(200);
      expect(b.started).toBe(false);
      await jest.advanceTimersByTimeAsync(50);
      expect(b.started).toBe(true);

      a.watcher!.dropped();
      a.finish();
      b.finish();
      await done;
    });
  });

  describe('T13: settings and the log line', () => {
    it('logs a warning for an out-of-range setting', async () => {
      process.env.EVER_JOBS_FANOUT_PARK_AFTER_MS = '10';
      const { service } = await runPacedLayout(4);
      expect(service.logger.warn).toHaveBeenCalledWith(expect.stringContaining('EVER_JOBS_FANOUT_PARK_AFTER_MS=10'));
    });

    it('warns once per service, not on every search', async () => {
      process.env.EVER_JOBS_FANOUT_PARK_AFTER_MS = '10';
      const quick: IScraper = { scrape: async () => new JobResponseDto([]) };
      const service = createService([[SITES[0], quick]], 4);
      for (let i = 0; i < 2; i++) {
        const done = service.searchJobsWithDiagnostics(new ScraperInputDto({ siteType: [SITES[0]] }));
        await jest.advanceTimersByTimeAsync(0);
        await done;
      }
      const parkWarnings = service.logger.warn.mock.calls.filter((c) => String(c[0]).includes('EVER_JOBS_FANOUT_PARK_AFTER_MS'));
      expect(parkWarnings).toHaveLength(1);
    });

    it('at concurrency 512 the cap equals concurrency, so nothing parks', async () => {
      process.env.EVER_JOBS_FANOUT_MAX_STARTED = '600';
      const { service, live } = await runPacedLayout(512);
      expect(live.peak).toBe(30);
      expect(parkLines(service)).toEqual([]);
    });
  });

  // Fake timers do not carry AsyncLocalStorage, so this one runs on real timers.
  describe('a source started by a park is not nested in the parked scrape', () => {
    it('gets its own proxy pin', async () => {
      jest.useRealTimers();
      process.env.EVER_JOBS_FANOUT_PARK_AFTER_MS = '50';
      const seen: { pin?: unknown }[] = [];
      let finishA = (): void => undefined;
      const a: IScraper = {
        scrape: () =>
          new Promise<JobResponseDto>((resolve) => {
            const ctx = getScrapeContext();
            seen[0] = { pin: ctx?.proxyPin };
            ctx?.queueWatcher?.queued();
            finishA = () => resolve(new JobResponseDto([]));
          }),
      };
      const b: IScraper = {
        scrape: async () => {
          const ctx = getScrapeContext();
          seen[1] = { pin: ctx?.proxyPin };
          finishA();
          return new JobResponseDto([]);
        },
      };
      const service = createService([[SITES[0], a], [SITES[1], b]], 1);
      await service.searchJobsWithDiagnostics(new ScraperInputDto({ siteType: [SITES[0], SITES[1]] }));

      expect(seen[1]).toBeDefined();
      expect(seen[1].pin).not.toBe(seen[0].pin);
    });
  });

  describe('T7: the stops with sources parked', () => {
    const count = (statuses: string[], status: string) => statuses.filter((s) => s === status).length;

    it('the deadline aborts parked scrapes, reports them as timed out and starts nothing after it', async () => {
      const { result, starts, doneAt, statuses } = await runPacedLayout(4, { config: { 'search.deadlineMs': 3000 } });

      expect(doneAt).toBeLessThan(3100);
      expect(Math.max(...starts)).toBeLessThan(3000);
      expect(count(statuses, 'deadline_aborted')).toBeGreaterThan(0);
      expect(count(statuses, 'error')).toBe(0);
      const reasons = new Set(result.perSource.map((row: SourceDiagnosticDto) => row.reason));
      expect([...reasons].sort()).toEqual(['empty', 'timeout']);
      expect(result.completeness.stopReason).toBe('deadline');
      expect(result.completeness.sourcesFailed).toBe(0);
    });

    it('the job ceiling starts no source once it is reached, and the fan-out resolves', async () => {
      const { result, starts, finishes } = await runPacedLayout(4, {
        config: { 'search.maxJobsPerSearch': 5 },
        jobsEach: 1,
      });

      const fifth = [...finishes].sort((a, b) => a - b)[4];
      expect(starts.filter((t) => t > fifth)).toEqual([]);
      expect(starts.length).toBeLessThan(30);
      expect(result.completeness.stopReason).toBe('job_ceiling');
      expect(result.perSource).toHaveLength(30);
    });

    it('a parked plugin that resolves its abort as a diagnostic is still counted as cancelled, not failed', async () => {
      const breaker = new CircuitBreakerService();
      const { result, doneAt, statuses, service } = await runPacedLayout(4, {
        cancelledAfterMs: 2000,
        resolveFailures: true,
        breaker,
      });

      expect(doneAt).toBeLessThan(3100);
      expect(result.cancelled).toBe(true);
      expect(result.completeness.sourcesFailed).toBe(0);
      expect(count(statuses, 'cancelled_aborted')).toBeGreaterThan(0);
      expect(count(statuses, 'fetch_error')).toBe(0);
      // Neutral, not a success: the breaker took no sample (a parked scrape's latency is at least 250 ms).
      const abortedSites = service.metrics.scraperRequestsTotal.inc.mock.calls
        .filter((c) => c[0].status === 'cancelled_aborted')
        .map((c) => c[0].site as Site);
      expect(abortedSites.length).toBeGreaterThan(0);
      expect(abortedSites.map((site) => breaker.health(site).p95LatencyMs)).toEqual(abortedSites.map(() => 0));
    });

    it('a disconnected caller has its parked scrapes aborted, not counted as failures', async () => {
      const breaker = new CircuitBreakerService();
      const { result, starts, doneAt, statuses, service } = await runPacedLayout(4, { cancelledAfterMs: 2000, breaker });

      // Without the abort the paced sources would hold the search for about 20 s.
      expect(doneAt).toBeLessThan(3100);
      expect(Math.max(...starts)).toBeLessThan(2000);
      expect(count(statuses, 'cancelled_aborted')).toBeGreaterThan(0);
      expect(count(statuses, 'error')).toBe(0);
      expect(result.cancelled).toBe(true);
      expect(result.completeness.sourcesFailed).toBe(0);
      expect(service.logger.warn).toHaveBeenCalledWith(expect.stringMatching(/stopped \d+ early \(parked scrapes aborted/));
      // Circuit-neutral: no source's breaker recorded the abort as an error.
      expect(LAYOUT_SITES.filter((site) => breaker.health(site).lastError !== undefined)).toEqual([]);
    });
  });

  describe('Spec 10011 T3: a disconnect while every started scrape is parked', () => {
    it('ends the fan-out at the disconnect, not at the cool-down, and sends nothing to the host after it', async () => {
      const limiter = new HostLimiter();
      const t0 = Date.now();
      const grants: number[] = [];
      const sites = SITES.slice(0, 3);
      const scraper: IScraper = {
        scrape: async () => {
          const ctx = getScrapeContext();
          const release = await limiter.acquire('host:cooling.test', {
            maxConcurrent: 1,
            minIntervalMs: 5000,
            jitterMs: 0,
            maxWaitMs: 0,
            adaptive: false,
            signal: ctx?.signal,
            watcher: ctx?.queueWatcher,
          });
          grants.push(Date.now() - t0);
          await sleep(10);
          release();
          return new JobResponseDto([]);
        },
      };
      const service = createService(sites.map((site) => [site, scraper]), 4);
      const caller = new AbortController();
      setTimeout(() => caller.abort(), 500);
      let doneAt = -1;
      const done = service
        .searchJobsWithDiagnostics(new ScraperInputDto({ siteType: sites }), { signal: caller.signal })
        .finally(() => (doneAt = Date.now() - t0));
      await jest.advanceTimersByTimeAsync(10_000);
      const result = await done;

      // The first scrape is granted at once; the other two park on the 5 s cool-down.
      expect(grants).toEqual([0]);
      expect(doneAt).toBeLessThan(600);
      expect(result.cancelled).toBe(true);
      expect(result.completeness.sourcesFailed).toBe(0);
    });
  });

  /** A scraper that takes `pages` grants in turn from `bucket`, recording the order it asked and was served in. */
  function pagedScraper(
    limiter: HostLimiter,
    tag: string,
    pages: number,
    minIntervalMs: number,
    order: { asked: string[]; served: string[] },
    live?: Live,
  ): IScraper {
    const scrape = async (): Promise<JobResponseDto> => {
      const ctx = getScrapeContext();
      for (let page = 0; page < pages; page++) {
        order.asked.push(`${tag}:${page}`);
        const release = await limiter.acquire('host:paced.test', {
          maxConcurrent: 1,
          minIntervalMs,
          jitterMs: 0,
          maxWaitMs: 0,
          adaptive: false,
          signal: ctx?.signal,
          watcher: ctx?.queueWatcher,
        });
        order.served.push(`${tag}:${page}`);
        await sleep(10);
        release();
      }
      return new JobResponseDto([]);
    };
    return { scrape: () => (live ? live.run(scrape) : scrape()) };
  }

  describe('T8: a source that pages through a paced bucket', () => {
    it('parks and resumes per page while the others run, and the cap holds', async () => {
      const limiter = new HostLimiter();
      const order = { asked: [] as string[], served: [] as string[] };
      const live = new Live();
      const quickStarts: number[] = [];
      const t0 = Date.now();
      const sites = SITES.slice(0, 8);
      const entries: [Site, IScraper][] = sites.map((site, i) => [
        site,
        i < 4
          ? pagedScraper(limiter, site, 5, 400, order, live)
          : { scrape: () => live.run(async () => (quickStarts.push(Date.now() - t0), new JobResponseDto([]))) },
      ]);
      process.env.EVER_JOBS_FANOUT_MAX_STARTED = '6';
      const service = createService(entries, 2);
      const done = service.searchJobsWithDiagnostics(new ScraperInputDto({ siteType: sites }));
      await jest.advanceTimersByTimeAsync(30_000);
      const result = await done;

      expect(order.served).toHaveLength(20);
      // Without parking the quick sources would wait for two paging sources to finish (about 4 s).
      expect(Math.max(...quickStarts)).toBeLessThan(1000);
      expect(live.peak).toBeLessThanOrEqual(6);
      expect(result.perSource.map((row: SourceDiagnosticDto) => row.reason)).toEqual(sites.map(() => 'empty'));
    });
  });

  describe('T9: two searches at once over the same paced bucket', () => {
    it('two searches on one service both resolve with their own counts, and the bucket serves first in, first out', async () => {
      const limiter = new HostLimiter();
      const order = { asked: [] as string[], served: [] as string[] };
      const sites = SITES.slice(0, 12);
      let call = 0;
      const service = createService(
        sites.map((site): [Site, IScraper] => [
          site,
          { scrape: () => pagedScraper(limiter, `${site}#${call++}`, 1, 200, order).scrape(new ScraperInputDto({})) },
        ]),
        2,
      );
      const first = service.searchJobsWithDiagnostics(new ScraperInputDto({ siteType: sites }));
      const second = service.searchJobsWithDiagnostics(new ScraperInputDto({ siteType: sites }));
      await jest.advanceTimersByTimeAsync(30_000);
      const [a, b] = await Promise.all([first, second]);

      for (const result of [a, b]) {
        expect(result.perSource.map((row: SourceDiagnosticDto) => row.reason)).toEqual(sites.map(() => 'empty'));
      }
      expect(order.served).toHaveLength(24);
      expect(order.served).toEqual(order.asked);
      // Each search keeps its own counts: two park lines, each with a peak within its own cap of 10.
      const lines = parkLines(service);
      expect(lines).toHaveLength(2);
      for (const line of lines) expect(Number(/most started at once (\d+)/.exec(line)![1])).toBeLessThanOrEqual(10);
    });
  });
});
