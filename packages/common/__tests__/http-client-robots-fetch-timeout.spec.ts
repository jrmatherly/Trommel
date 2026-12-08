import 'reflect-metadata';
import { Server, createServer } from 'http';
import { AddressInfo, Socket } from 'net';
import { Logger } from '@nestjs/common';
import { classifyScrapeError } from '@ever-jobs/models';

import { HttpClient } from '../src/http/http-client';
import { CRAWL_ENV } from '../src/http/crawl/defaults';
import { EGRESS_GUARD_ENV } from '../src/http/crawl/egress-guard';
import { CRAWL_EXTRA_ENV, resetCrawlPolicyEnvCache } from '../src/http/crawl/env';
import { RobotsUnreachableError } from '../src/http/crawl/errors';
import { HostLimiter, resetHostLimiter } from '../src/http/crawl/host-limiter';
import { ROBOTS_CACHE_DEFAULTS, ROBOTS_CACHE_ENV, RobotsTxtCache, resetRobotsTxtCache } from '../src/http/crawl/robots';
import { resetEffectiveCrawlPolicyCache } from '../src/http/crawl/scrape-context';

/**
 * Spec 10023 — a robots.txt fetch is capped at `EVER_JOBS_CRAWL_ROBOTS_FETCH_TIMEOUT_MS`
 * (the smaller of it and the request timeout), as the fetch's own axios timeout. Real
 * axios against a loopback server that accepts the connection and never answers; real
 * timers; no network. The cap is 300 ms and the request timeout 5 s, so "well before
 * the request timeout" is a 2.5 s bound: wide for a slow CI pod, and still red on the
 * pre-10023 code, which waits the full 5 s.
 */

const CAP_MS = 300;
const BOUND_MS = 2500;
// Spelled out (not `CRAWL_EXTRA_ENV.ROBOTS_FETCH_TIMEOUT_MS`) so the suite also runs, red, on the pre-10023 code.
const FETCH_TIMEOUT = 'EVER_JOBS_CRAWL_ROBOTS_FETCH_TIMEOUT_MS';

const ENV_KEYS = [
  ...Object.values(CRAWL_ENV),
  ...Object.values(CRAWL_EXTRA_ENV),
  ...Object.values(ROBOTS_CACHE_ENV),
  EGRESS_GUARD_ENV.ALLOW_HOSTS,
  'DEFAULT_PROXIES',
  'HTTP_PROXY',
  'http_proxy',
  'HTTPS_PROXY',
  'https_proxy',
  'ALL_PROXY',
  'all_proxy',
  'NO_PROXY',
  'no_proxy',
];

describe('robots.txt fetch timeout (Spec 10023)', () => {
  const saved: Record<string, string | undefined> = {};
  const sockets: Socket[] = [];
  let server: Server;
  let port = 0;
  let hits: string[] = [];

  const setEnv = (vars: Record<string, string | undefined>): void => {
    for (const [name, value] of Object.entries(vars)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    resetCrawlPolicyEnvCache();
    resetEffectiveCrawlPolicyCache();
  };

  beforeAll(async () => {
    for (const name of ENV_KEYS) saved[name] = process.env[name];
    // Accepts every connection, reads the request, never answers.
    server = createServer((req) => {
      hits.push(req.url ?? '');
    });
    server.on('connection', (socket) => sockets.push(socket));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    setEnv(saved);
    resetHostLimiter();
    resetRobotsTxtCache();
    for (const socket of sockets) socket.destroy();
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    hits = [];
    setEnv(Object.fromEntries(ENV_KEYS.map((name) => [name, undefined])));
    setEnv({
      [CRAWL_ENV.CALLER_OVERRIDES]: 'any',
      [CRAWL_ENV.ROBOTS_TXT]: 'respect',
      // The loopback server is a private address, which the egress guard refuses unless listed.
      [EGRESS_GUARD_ENV.ALLOW_HOSTS]: '127.0.0.1',
      [FETCH_TIMEOUT]: String(CAP_MS),
    });
    resetHostLimiter();
    resetRobotsTxtCache();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    for (const socket of sockets.splice(0)) socket.destroy();
  });

  const pageUrl = (path = '/jobs') => `http://127.0.0.1:${port}${path}`;

  /** A client with its own limiter and robots cache; records when each limiter slot is freed. */
  function client(options: { timeout?: number; timeoutFromCaller?: boolean; now?: () => number } = {}) {
    const limiter = new HostLimiter();
    const releases: number[] = [];
    const acquire = limiter.acquire.bind(limiter);
    jest.spyOn(limiter, 'acquire').mockImplementation(async (key, acquireOptions) => {
      const release = await acquire(key, acquireOptions);
      return () => {
        releases.push(Date.now());
        release();
      };
    });
    const penalize = jest.spyOn(limiter, 'penalize');
    const robotsTxtCache = new RobotsTxtCache(options.now ? { now: options.now } : {});
    const http = new HttpClient({
      retries: 0,
      timeout: options.timeout ?? 5,
      timeoutFromCaller: options.timeoutFromCaller,
      hostLimiter: limiter,
      robotsTxtCache,
    });
    return { http, releases, penalize };
  }

  async function timed(promise: Promise<unknown>): Promise<{ error: unknown; elapsed: number }> {
    const start = Date.now();
    const error = await promise.then(
      () => undefined,
      (err: unknown) => err,
    );
    return { error, elapsed: Date.now() - start };
  }

  it('refuses as robots_unreachable at the cap, not the request timeout, and frees the host slot then', async () => {
    const debug = jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    const { http, releases } = client();

    const start = Date.now();
    const { error, elapsed } = await timed(http.get(pageUrl()));

    expect(error).toBeInstanceOf(RobotsUnreachableError);
    expect(classifyScrapeError(error).reason).toBe('robots_unreachable');
    expect(elapsed).toBeGreaterThanOrEqual(CAP_MS - 50);
    expect(elapsed).toBeLessThan(BOUND_MS);
    expect(hits).toEqual(['/robots.txt']); // the page was never requested
    expect(releases).toHaveLength(1); // the robots.txt fetch's slot
    expect(releases[0] - start).toBeLessThan(BOUND_MS);
    const lines = debug.mock.calls.map((call) => String(call[0]));
    expect(lines).toContainEqual(expect.stringMatching(new RegExp(`robots\\.txt ${pageUrl('/robots.txt')} failed after \\d+ ms`)));
  }, 20_000);

  it('keeps the refusal for the 5-minute error TTL, then fetches again', async () => {
    let clock = 1_000_000;
    const { http } = client({ now: () => clock });

    const first = await timed(http.get(pageUrl('/a')));
    const second = await timed(http.get(pageUrl('/b')));
    clock += ROBOTS_CACHE_DEFAULTS.errorTtlMs - 1;
    const third = await timed(http.get(pageUrl('/c')));

    for (const outcome of [first, second, third]) expect(outcome.error).toBeInstanceOf(RobotsUnreachableError);
    expect(first.elapsed).toBeLessThan(BOUND_MS);
    expect(hits).toEqual(['/robots.txt']);

    clock += 1;
    const fourth = await timed(http.get(pageUrl('/d')));
    expect(fourth.error).toBeInstanceOf(RobotsUnreachableError);
    expect(fourth.elapsed).toBeLessThan(BOUND_MS);
    expect(hits).toEqual(['/robots.txt', '/robots.txt']);
  }, 30_000);

  it('a cap above the request timeout yields the request timeout', async () => {
    setEnv({ [FETCH_TIMEOUT]: '5000' });
    const { http } = client({ timeout: 1 });

    const { error, elapsed } = await timed(http.get(pageUrl()));

    expect(error).toBeInstanceOf(RobotsUnreachableError);
    expect(elapsed).toBeGreaterThanOrEqual(950);
    expect(elapsed).toBeLessThan(4000);
  }, 20_000);

  it('a cap hit does not cool the bucket, even with serverErrorCooldownMs on', async () => {
    setEnv({ [CRAWL_ENV.SERVER_ERROR_COOLDOWN_MS]: '30000' });
    // Owner decision (Spec 10023 review): the cache's unreachable entry is the whole
    // penalty; a slow robots.txt must not cool every tenant of a domain-scoped bucket.
    for (const timeoutFromCaller of [false, true]) {
      const { http, penalize } = client({ timeout: 2, timeoutFromCaller });

      const { error, elapsed } = await timed(http.get(pageUrl()));

      expect(error).toBeInstanceOf(RobotsUnreachableError);
      expect(penalize).not.toHaveBeenCalled();
      expect(elapsed).toBeLessThan(1500);
    }
  }, 20_000);

  it('a timeout at the uncapped request timeout still cools the bucket (the pre-10023 behaviour)', async () => {
    setEnv({ [CRAWL_ENV.SERVER_ERROR_COOLDOWN_MS]: '30000', [FETCH_TIMEOUT]: '5000' });
    const { http, penalize } = client({ timeout: 1 });

    const { error } = await timed(http.get(pageUrl()));

    expect(error).toBeInstanceOf(RobotsUnreachableError);
    expect(penalize).toHaveBeenCalledWith(expect.any(String), 30_000);
  }, 20_000);

  it('a fetch that ends at the caller\'s own short timeout is still exempt (Spec 1715 C0)', async () => {
    setEnv({ [CRAWL_ENV.SERVER_ERROR_COOLDOWN_MS]: '30000', [FETCH_TIMEOUT]: '5000' });
    const { http, penalize } = client({ timeout: 1, timeoutFromCaller: true });

    const { error } = await timed(http.get(pageUrl()));

    expect(error).toBeInstanceOf(RobotsUnreachableError);
    expect(penalize).not.toHaveBeenCalled();
  }, 20_000);

  it('logs a cap hit once per origin while the refusal is cached', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const { http } = client();

    await timed(http.get(pageUrl('/a')));
    await timed(http.get(pageUrl('/b')));

    const capLines = log.mock.calls.map((call) => String(call[0])).filter((line) => line.includes(FETCH_TIMEOUT));
    expect(capLines).toEqual([
      `robots.txt ${pageUrl('/robots.txt')} did not answer within ${CAP_MS} ms (${FETCH_TIMEOUT}); ` +
        'retried after the error TTL',
    ]);
  }, 30_000);

  it('legacy with respect and no cap set waits out the request timeout (the pre-10023 behaviour)', async () => {
    setEnv({ [CRAWL_ENV.PRESET]: 'legacy', [FETCH_TIMEOUT]: undefined });
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const { http } = client({ timeout: 1 });

    const { error, elapsed } = await timed(http.get(pageUrl()));

    expect(error).toBeInstanceOf(RobotsUnreachableError);
    expect(elapsed).toBeGreaterThanOrEqual(950);
    expect(log.mock.calls.map((call) => String(call[0])).filter((line) => line.includes(FETCH_TIMEOUT))).toEqual([]);
  }, 20_000);
});
