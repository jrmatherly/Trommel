import 'reflect-metadata';
import { HttpException, INestApplication, Logger } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AnalyticsService } from '@ever-jobs/analytics';
import { getScrapeContext } from '@ever-jobs/common';
import { IScraper, JobResponseDto, ScraperInputDto, Site } from '@ever-jobs/models';
import { CacheService } from '../../cache/cache.service';
import { HttpExceptionFilter } from '../../filters/http-exception.filter';
import { JobsAggregator } from '../jobs.aggregator';
import { JobsController } from '../jobs.controller';
import { JobsService } from '../jobs.service';
import {
  MAX_CONCURRENT_SEARCHES_ENV_VAR,
  SearchBusyException,
  resetSearchGate,
  runWithSearchSlot,
} from '../search-gate';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const request = require('supertest');

const BUSY_DETAIL = 'Too many searches are running. Retry in a few seconds.';
const SITE = Site.LINKEDIN;

/** A scraper that holds every call until `release()`, counting calls in flight. */
class GatedScraper implements IScraper {
  inFlight = 0;
  maxInFlight = 0;
  started = 0;
  signals: (AbortSignal | undefined)[] = [];
  private waiters: (() => void)[] = [];

  async scrape(): Promise<JobResponseDto> {
    this.started++;
    this.inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    this.signals.push(getScrapeContext()?.signal);
    await new Promise<void>((resolve) => this.waiters.push(resolve));
    this.inFlight--;
    return new JobResponseDto([]);
  }

  release(): void {
    for (const resolve of this.waiters.splice(0)) resolve();
  }
}

/** A `JobsService` over one scraper (same shape as jobs.service.plugin-crawl.spec.ts). */
function createService(scraper: IScraper, config: Record<string, unknown> = {}): JobsService {
  const service: any = Object.create(JobsService.prototype);
  service.logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
  service.registry = {
    size: 1,
    siteForDomain: () => undefined,
    getScraper: (s: Site) => (s === SITE ? scraper : undefined),
    listSiteKeys: () => [SITE],
    listAtsSites: () => [],
    listSources: () => [],
    getMetadata: (s: Site) => ({ site: s, name: String(s), category: 'job-board' }),
  };
  service.configService = {
    get: (key: string, def?: unknown) => {
      if (key in config) return config[key];
      if (key === 'retry') return { defaultRetries: 0, defaultDelayMs: 1, defaultBackoff: 'linear', perSource: {} };
      if (key === 'search.deadlineMs') return 0;
      return def;
    },
  };
  service.metrics = {
    scraperDuration: { startTimer: () => () => undefined },
    scraperRequestsTotal: { inc: jest.fn() },
  };
  service.circuitBreaker = undefined;
  return service as JobsService;
}

const input = (): ScraperInputDto => new ScraperInputDto({ siteType: [SITE], searchTerm: 'engineer' });

async function flush(rounds = 50): Promise<void> {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** How many slots are free: asks for `max + 1` slots at once and counts those granted. */
async function freeSlots(max: number): Promise<number> {
  const hold: (() => void)[] = [];
  const runs: Promise<unknown>[] = [];
  let taken = 0;
  for (let i = 0; i < max + 1; i++) {
    runs.push(
      runWithSearchSlot(async () => {
        taken++;
        await new Promise<void>((resolve) => hold.push(resolve));
      }).catch(() => undefined),
    );
  }
  hold.forEach((resolve) => resolve());
  await Promise.all(runs);
  return taken;
}

describe('JobsService — process-wide limit on concurrent searches (SEC-9)', () => {
  const saved = process.env[MAX_CONCURRENT_SEARCHES_ENV_VAR];

  beforeEach(() => {
    delete process.env[MAX_CONCURRENT_SEARCHES_ENV_VAR];
    resetSearchGate();
  });

  afterAll(() => {
    if (saved === undefined) delete process.env[MAX_CONCURRENT_SEARCHES_ENV_VAR];
    else process.env[MAX_CONCURRENT_SEARCHES_ENV_VAR] = saved;
    resetSearchGate();
  });

  it('20 concurrent searches never run more than 8 scrapes at once, and 12 reject with status 503', async () => {
    const scraper = new GatedScraper();
    const service = createService(scraper);
    const runs = Array.from({ length: 20 }, () => service.searchJobsWithDiagnostics(input()));
    const settled = Promise.allSettled(runs);
    await flush();
    expect(scraper.maxInFlight).toBeLessThanOrEqual(8);
    scraper.release();
    const results = await settled;
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toHaveLength(12);
    for (const r of rejected) {
      expect(r.reason).toBeInstanceOf(SearchBusyException);
      expect((r.reason as HttpException).getStatus()).toBe(503);
      expect((r.reason as HttpException).message).toBe(BUSY_DETAIL);
    }
    expect(scraper.started).toBe(8);
  });

  it('a slot is released when a search throws', async () => {
    const scraper = new GatedScraper();
    const service = createService(scraper);
    // captureRaw with the operator switch off throws ForbiddenException inside the search.
    const failures = await Promise.allSettled(
      Array.from({ length: 8 }, () => service.searchJobsWithDiagnostics(input(), { captureRaw: true })),
    );
    expect(failures.every((r) => r.status === 'rejected' && (r.reason as HttpException).getStatus() === 403)).toBe(true);
    const ok = service.searchJobsWithDiagnostics(input());
    await flush();
    scraper.release();
    await expect(ok).resolves.toMatchObject({ jobs: [] });
  });

  it('one search at a time is never refused across 50 runs', async () => {
    const scraper = new GatedScraper();
    const service = createService(scraper);
    for (let i = 0; i < 50; i++) {
      const run = service.searchJobsWithDiagnostics(input());
      await flush(5);
      scraper.release();
      await expect(run).resolves.toMatchObject({ jobs: [] });
    }
    expect(scraper.started).toBe(50);
  });

  it('two concurrent searches both run', async () => {
    // Review Focus 4: a GraphQL operation that batches two `searchJobs` fields runs both at once.
    const scraper = new GatedScraper();
    const service = createService(scraper);
    const runs = Promise.allSettled([
      service.searchJobsWithDiagnostics(input()),
      service.searchJobsWithDiagnostics(input()),
    ]);
    await flush();
    expect(scraper.inFlight).toBe(2);
    scraper.release();
    expect((await runs).map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  });

  it('EVER_JOBS_MAX_CONCURRENT_SEARCHES=0 runs all 20', async () => {
    process.env[MAX_CONCURRENT_SEARCHES_ENV_VAR] = '0';
    const scraper = new GatedScraper();
    const service = createService(scraper);
    const runs = Promise.allSettled(Array.from({ length: 20 }, () => service.searchJobsWithDiagnostics(input())));
    await flush();
    expect(scraper.maxInFlight).toBe(20);
    scraper.release();
    expect((await runs).every((r) => r.status === 'fulfilled')).toBe(true);
  });

  it.each(['-0', '0e1', '0.0', '00', '-1', '-8', '1e1', '1.5', ' ', 'x'])(
    'EVER_JOBS_MAX_CONCURRENT_SEARCHES=%j is not a plain non-negative integer: the default 8 applies',
    async (value) => {
      process.env[MAX_CONCURRENT_SEARCHES_ENV_VAR] = value;
      expect(await freeSlots(30)).toBe(8);
    },
  );

  it('EVER_JOBS_MAX_CONCURRENT_SEARCHES=3 allows 3', async () => {
    process.env[MAX_CONCURRENT_SEARCHES_ENV_VAR] = '3';
    expect(await freeSlots(30)).toBe(3);
  });

  it('a slot is released when the caller cancels', async () => {
    const scraper = new GatedScraper();
    const service = createService(scraper);
    const result = await service.searchJobsWithDiagnostics(input(), { signal: AbortSignal.abort() });
    expect(result.cancelled).toBe(true);
    expect(scraper.started).toBe(0);
    expect(await freeSlots(8)).toBe(8);
  });

  it('a slot is released at the deadline while the abandoned scrape is aborted, not awaited', async () => {
    const scraper = new GatedScraper();
    const service = createService(scraper, { 'search.deadlineMs': 20 });
    const result = await service.searchJobsWithDiagnostics(input());
    expect(result.completeness).toMatchObject({ complete: false, stopReason: 'deadline' });
    // The scrape still holds its promise: it was signalled, and nothing waits for it.
    expect(scraper.inFlight).toBe(1);
    expect(scraper.signals[0]?.aborted).toBe(true);
    expect(await freeSlots(8)).toBe(8);
    scraper.release();
  });

  it('logs one warn per refusal with the running count and the limit', async () => {
    process.env[MAX_CONCURRENT_SEARCHES_ENV_VAR] = '1';
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    let release!: () => void;
    const held = runWithSearchSlot(() => new Promise<void>((resolve) => (release = resolve)));
    await expect(runWithSearchSlot(async () => 1)).rejects.toBeInstanceOf(SearchBusyException);
    await expect(runWithSearchSlot(async () => 1)).rejects.toBeInstanceOf(SearchBusyException);
    release();
    await held;
    await runWithSearchSlot(async () => 1);
    expect(warn.mock.calls).toEqual([
      ['Search refused: 1 running, limit 1'],
      ['Search refused: 1 running, limit 1'],
    ]);
    warn.mockRestore();
  });

  it('adds under 1 ms per search on average (1,000 calls)', async () => {
    const started = performance.now();
    for (let i = 0; i < 1000; i++) await runWithSearchSlot(async () => 1);
    expect((performance.now() - started) / 1000).toBeLessThan(1);
  });
});

describe('POST /api/jobs/search over the limit (real JobsController)', () => {
  let app: INestApplication;
  const waiters: (() => void)[] = [];
  const scraper = new GatedScraper();

  beforeAll(async () => {
    resetSearchGate();
    const service: any = createService(scraper);
    service.runSearch = async () => {
      await new Promise<void>((resolve) => waiters.push(resolve));
      return { jobs: [], perSource: [], completeness: { complete: true }, rawBySource: {} };
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [JobsController],
      providers: [
        { provide: JobsService, useValue: service },
        {
          provide: JobsAggregator,
          useValue: {
            aggregateRaw: async (raw: unknown[]) => ({ jobs: raw, rawCount: raw.length, outputCount: raw.length, deduped: true }),
          },
        },
        { provide: AnalyticsService, useValue: {} },
        { provide: CacheService, useValue: { get: async () => null, set: async () => undefined } },
        { provide: ConfigService, useValue: { get: (_key: string, def?: unknown) => def } },
        { provide: APP_FILTER, useClass: HttpExceptionFilter },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    waiters.forEach((resolve) => resolve());
    scraper.release();
    await app?.close();
    resetSearchGate();
  });

  it('9 parallel searches: exactly one answers 503 with the busy detail', async () => {
    const server = app.getHttpServer();
    const replies = Array.from({ length: 9 }, (_, i) =>
      request(server)
        .post('/api/jobs/search')
        .send({ siteType: [SITE], searchTerm: `engineer ${i}` })
        .then((res: { status: number; body: unknown }) => res),
    );
    for (let i = 0; i < 200 && waiters.length < 8; i++) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(waiters).toHaveLength(8);
    const refused = await Promise.race(replies);
    expect(refused.status).toBe(503);
    expect(refused.body).toMatchObject({ statusCode: 503, detail: BUSY_DETAIL });
    waiters.forEach((resolve) => resolve());
    const all = await Promise.all(replies);
    expect(all.filter((res) => res.status === 503)).toHaveLength(1);
    expect(all.filter((res) => res.status < 300)).toHaveLength(8);
  });
});
