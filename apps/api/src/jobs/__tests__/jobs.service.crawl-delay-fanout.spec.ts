import 'reflect-metadata';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { Logger } from '@nestjs/common';
import { IScraper, JobResponseDto, ScraperInputDto, Site } from '@ever-jobs/models';
import {
  CRAWL_ENV,
  PluginCrawlPolicy,
  createHttpClient,
  resetCrawlPolicyEnvCache,
  resetEffectiveCrawlPolicyCache,
  resetHostLimiter,
  resetRobotsTxtCache,
} from '@ever-jobs/common';
import { JobsService } from '../jobs.service';

/**
 * Spec 10007 §4.2 (T7) and Spec 10008 T11 — a measurement with acceptance bounds. The real
 * HttpClient, HostLimiter, RobotsTxtCache and JobsService fan-out (64 workers)
 * run against loopback stubs: N sources share one origin that sends a
 * `Crawl-delay` under Lever's builtin policy, with M sources on their own
 * origins before and after that block, as the Lever plugins sit in dispatch
 * order. Run with `EVER_JOBS_MEASURE_CRAWL_DELAY=1`; `EVER_JOBS_MEASURE_CRAWL_DELAY_S`
 * sets the delay in seconds (default 0.1, the scaled run; 1 for the real one).
 * Each delay runs with fan-out parking on (the defaults) and off.
 */
const MEASURE = process.env.EVER_JOBS_MEASURE_CRAWL_DELAY === '1';
const DELAY_S = Number(process.env.EVER_JOBS_MEASURE_CRAWL_DELAY_S ?? '0.1');
const N = 181;
const M_BEFORE = 100;
const M_AFTER = 100;
const ANSWER_MS = 50;
// Lever's entry in BUILTIN_HOST_POLICIES; the stub's host is 127.0.0.1:<port>, so it comes in as the plugin layer.
const LEVER_POLICY: PluginCrawlPolicy = { maxConcurrentPerHost: 12, minIntervalMs: 0 };
const PARK_ENV = 'EVER_JOBS_FANOUT_PARK_AFTER_MS';
const MAX_STARTED_ENV = 'EVER_JOBS_FANOUT_MAX_STARTED';
// Spec 10008 §6 T11: the after-block sources' latest finish, and the cap of live scrapes at 64 workers.
const AFTER_MAX_S = 2.25;
const MAX_STARTED = 320;

type Group = 'before' | 'delayed' | 'after';
interface Timing {
  group: Group;
  startMs: number;
  finishMs: number;
}

async function stub(robots: () => string): Promise<{ server: Server; base: string }> {
  const server = createServer((req, res) => {
    setTimeout(() => {
      res.setHeader('content-type', req.url === '/robots.txt' ? 'text/plain' : 'application/json');
      res.end(req.url === '/robots.txt' ? robots() : '[]');
    }, ANSWER_MS);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

function createService(
  entries: { site: Site; scraper: IScraper; crawl?: PluginCrawlPolicy }[],
  logLines: string[],
): JobsService {
  const bySite = new Map(entries.map((e) => [e.site, e]));
  const service: any = Object.create(JobsService.prototype);
  service.logger = { log: (line: unknown) => logLines.push(String(line)), warn: () => undefined, error: () => undefined, debug: () => undefined };
  service.registry = {
    size: bySite.size,
    siteForDomain: () => undefined,
    getScraper: (site: Site) => bySite.get(site)?.scraper,
    listSiteKeys: () => [...bySite.keys()],
    listAtsSites: () => [],
    listSources: () => [],
    getMetadata: (site: Site) => {
      const crawl = bySite.get(site)?.crawl;
      return { site, name: String(site), category: 'company', ...(crawl ? { crawl } : {}) };
    },
  };
  service.configService = {
    get: (key: string, def?: unknown) => {
      if (key === 'retry') return { defaultRetries: 0, defaultDelayMs: 0, defaultBackoff: 'linear', perSource: {} };
      if (key === 'search.concurrency') return 64;
      if (key === 'search.deadlineMs') return 0;
      return def;
    },
  };
  service.metrics = {
    scraperDuration: { startTimer: () => () => undefined },
    scraperRequestsTotal: { inc: () => undefined },
  };
  return service as JobsService;
}

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};
const seconds = (ms: number) => Number((ms / 1000).toFixed(2));

(MEASURE ? describe : describe.skip)('JobsService fan-out under a shared Crawl-delay (Spec 10007 §4.2)', () => {
  const servers: Server[] = [];
  let delayedBase: string;
  const otherBases: string[] = [];
  let crawlDelay = 0;
  const savedRobots = process.env[CRAWL_ENV.ROBOTS_TXT];
  const savedPark = process.env[PARK_ENV];
  const savedMaxStarted = process.env[MAX_STARTED_ENV];

  beforeAll(async () => {
    // HttpClient logs every robots.txt fetch at debug; 400 lines would bury the report.
    Logger.overrideLogger(['error', 'warn']);
    process.env[CRAWL_ENV.ROBOTS_TXT] = 'respect';
    resetCrawlPolicyEnvCache();
    const delayed = await stub(() => `User-agent: *\n${crawlDelay > 0 ? `Crawl-delay: ${crawlDelay}\n` : ''}Allow: /\n`);
    servers.push(delayed.server);
    delayedBase = delayed.base;
    for (let i = 0; i < M_BEFORE + M_AFTER; i++) {
      const other = await stub(() => 'User-agent: *\nAllow: /\n');
      servers.push(other.server);
      otherBases.push(other.base);
    }
  });
  afterAll(async () => {
    Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose']);
    await Promise.all(servers.map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
    if (savedRobots === undefined) delete process.env[CRAWL_ENV.ROBOTS_TXT];
    else process.env[CRAWL_ENV.ROBOTS_TXT] = savedRobots;
    if (savedPark === undefined) delete process.env[PARK_ENV];
    else process.env[PARK_ENV] = savedPark;
    if (savedMaxStarted === undefined) delete process.env[MAX_STARTED_ENV];
    else process.env[MAX_STARTED_ENV] = savedMaxStarted;
    resetCrawlPolicyEnvCache();
    resetEffectiveCrawlPolicyCache();
    resetHostLimiter();
    resetRobotsTxtCache();
  });

  async function measure(delayS: number, parking: boolean) {
    crawlDelay = delayS;
    delete process.env[MAX_STARTED_ENV];
    if (parking) delete process.env[PARK_ENV];
    else process.env[PARK_ENV] = '0';
    resetEffectiveCrawlPolicyCache();
    resetHostLimiter();
    resetRobotsTxtCache();

    const sites = Object.values(Site).slice(0, M_BEFORE + N + M_AFTER);
    const timings = new Map<Site, Timing>();
    let t0 = 0;
    const entries = sites.map((site, i) => {
      const group: Group = i < M_BEFORE ? 'before' : i < M_BEFORE + N ? 'delayed' : 'after';
      const url = group === 'delayed' ? `${delayedBase}/jobs/${i}` : `${otherBases[group === 'before' ? i : i - N]}/jobs`;
      const scraper: IScraper = {
        scrape: async () => {
          const startMs = Date.now() - t0;
          await createHttpClient({ retries: 0, timeout: 30, egressAllowHosts: ['127.0.0.1'] }).get(url);
          timings.set(site, { group, startMs, finishMs: Date.now() - t0 });
          return new JobResponseDto([]);
        },
      };
      return { site, scraper, ...(group === 'delayed' ? { crawl: LEVER_POLICY } : {}) };
    });

    const logLines: string[] = [];
    const service = createService(entries, logLines);
    t0 = Date.now();
    const { perSource } = await service.searchJobsWithDiagnostics(new ScraperInputDto({ siteType: sites }));
    const fanOutMs = Date.now() - t0;

    expect(perSource).toHaveLength(sites.length);
    expect(perSource.filter((r) => r.reason !== 'empty')).toEqual([]);
    expect(timings.size).toBe(sites.length);

    const of = (group: Group) => [...timings.values()].filter((t) => t.group === group);
    const delayed = of('delayed');
    const finishes = (group: Group) => of(group).map((t) => t.finishMs);
    const spread = (group: Group) => ({ p50: seconds(percentile(finishes(group), 50)), max: seconds(Math.max(...finishes(group))) });
    const delayedSpanMs = Math.max(...delayed.map((t) => t.finishMs)) - Math.min(...delayed.map((t) => t.startMs));
    // The park line (Spec 10008 T13) gives the most scrapes started at once; no line means nothing parked.
    const parkLine = logLines.find((l) => l.startsWith('Fan-out parked'));
    const peakStarted = Number(/most started at once (\d+)/.exec(parkLine ?? '')?.[1] ?? NaN);
    return {
      crawlDelayS: delayS,
      parking,
      parkLine: parkLine ?? 'none',
      peakStarted,
      allDelayedS: seconds(Math.max(...delayed.map((t) => t.finishMs))),
      delayedSpanS: seconds(delayedSpanMs),
      fanOutS: seconds(fanOutMs),
      before: spread('before'),
      after: spread('after'),
      afterFirstStartS: seconds(Math.min(...of('after').map((t) => t.startMs))),
      delayedSpanMs,
    };
  }

  it(
    `N=${N} sources on one Crawl-delay origin, ${M_BEFORE} before and ${M_AFTER} after, d=${DELAY_S}s, parking on and off`,
    async () => {
      const delayOn = await measure(DELAY_S, true);
      const delayOff = await measure(DELAY_S, false);
      const plainOn = await measure(0, true);
      const plainOff = await measure(0, false);

      const report = ({ delayedSpanMs: _span, ...rest }: Awaited<ReturnType<typeof measure>>) => JSON.stringify(rest);
      process.stdout.write(
        `\n[crawl-delay fan-out] N=${N} M=${M_BEFORE}+${M_AFTER} workers=64 answer=${ANSWER_MS}ms\n` +
          `  delay, parking on:     ${report(delayOn)}\n` +
          `  delay, parking off:    ${report(delayOff)}\n` +
          `  no delay, parking on:  ${report(plainOn)}\n` +
          `  no delay, parking off: ${report(plainOff)}\n`,
      );

      // The first start is not delayed, so N starts need at least (N − 1) × d, parked or not.
      for (const run of [delayOn, delayOff]) {
        expect(run.delayedSpanMs).toBeGreaterThanOrEqual((N - 1) * DELAY_S * 1000);
      }
      // Spec 10008 T11: the sources after the block no longer wait for it.
      expect(delayOn.after.max).toBeLessThanOrEqual(AFTER_MAX_S);
      expect(delayOn.afterFirstStartS).toBeLessThan(5);
      expect(plainOn.after.max).toBeLessThanOrEqual(AFTER_MAX_S);
      expect(delayOn.parkLine).not.toBe('none');
      expect(delayOn.peakStarted).toBeLessThanOrEqual(MAX_STARTED);
      // Parking is what brings the finish under the bound: off, the block holds the rest back.
      expect(delayOff.after.max).toBeGreaterThan(AFTER_MAX_S);
      if (DELAY_S === 1) expect(delayOn.fanOutS).toBeLessThanOrEqual(190);
    },
    (N + 30) * DELAY_S * 1000 * 3 + 180_000,
  );
});
