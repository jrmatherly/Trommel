import 'reflect-metadata';
import { AddressInfo } from 'net';
import { createServer, Server } from 'http';
import { gzipSync } from 'zlib';
import { HttpClient } from '../src/http/http-client';
import { CRAWL_ENV } from '../src/http/crawl/defaults';
import { resetCrawlPolicyEnvCache } from '../src/http/crawl/env';
import { resetHostLimiter } from '../src/http/crawl/host-limiter';
import { resetEffectiveCrawlPolicyCache } from '../src/http/crawl/scrape-context';
import {
  DEFAULT_MAX_RESPONSE_BYTES,
  MAX_RESPONSE_BYTES_ENV_VAR,
  resolveMaxResponseBytes,
} from '../src/http/response-cap';

const CAP_ENV = 'EVER_JOBS_HTTP_MAX_RESPONSE_BYTES';
const MIB = 1024 * 1024;
const PLAIN = Buffer.alloc(2 * MIB, 'a');
const GZIPPED = gzipSync(Buffer.alloc(2 * MIB));

function resetCrawlState(): void {
  resetCrawlPolicyEnvCache();
  resetEffectiveCrawlPolicyCache();
  resetHostLimiter();
}

describe('HttpClient response size cap (SEC-8)', () => {
  let server: Server;
  let base = '';
  let hits = 0;

  beforeAll(async () => {
    server = createServer((req, res) => {
      hits++;
      if (req.url?.startsWith('/gzip')) {
        res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Encoding': 'gzip' });
        res.end(GZIPPED);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(PLAIN);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    delete process.env[CAP_ENV];
    delete process.env[CRAWL_ENV.CALLER_OVERRIDES];
    resetCrawlState();
  });

  beforeEach(() => {
    hits = 0;
    process.env[CAP_ENV] = String(MIB);
    // Unlocked so the client's `retries: 3` stands and a retry would be visible.
    process.env[CRAWL_ENV.CALLER_OVERRIDES] = 'any';
    resetCrawlState();
  });

  const client = () => new HttpClient({ egressAllowHosts: ['127.0.0.1'], retries: 3 });

  it('refuses a 2 MiB body when the cap is 1 MiB', async () => {
    await expect(client().get(`${base}/plain?t=1`)).rejects.toThrow(/maxContentLength/);
  });

  it('refuses 2 MiB of gzip that is a few KB on the wire', async () => {
    expect(GZIPPED.length).toBeLessThan(64 * 1024);
    await expect(client().get(`${base}/gzip?t=2`)).rejects.toThrow(/maxContentLength/);
  });

  it('does not retry an oversize response', async () => {
    await expect(client().get(`${base}/plain?t=3`)).rejects.toThrow(/maxContentLength/);
    expect(hits).toBe(1);
  });

  it('a per-request maxContentLength of 4 MiB lets the 2 MiB body through', async () => {
    const res = await client().get<string>(`${base}/plain?t=4`, { maxContentLength: 4 * MIB });
    expect(res.data.length).toBe(2 * MIB);
  });

  it('with the variable unset the instance default is 67108864; with 0 there is no cap', async () => {
    delete process.env[CAP_ENV];
    expect(client().getAxiosInstance().defaults.maxContentLength).toBe(67108864);

    process.env[CAP_ENV] = '0';
    const uncapped = client();
    expect([undefined, -1]).toContain(uncapped.getAxiosInstance().defaults.maxContentLength);
    const res = await uncapped.get<string>(`${base}/plain?t=5`);
    expect(res.data.length).toBe(2 * MIB);
  });

  it('resolveMaxResponseBytes: only "0" means no cap; a plain positive integer is the cap', () => {
    const at = (v?: string) => resolveMaxResponseBytes({ [MAX_RESPONSE_BYTES_ENV_VAR]: v });
    expect([at('0'), at(' 0 '), at('1048576')]).toEqual([0, 0, MIB]);
  });

  it.each([undefined, ' ', 'lots', '-0', '0e1', '0.0', '00', '-5', '-1048576', '0.5', '0.999', '1.5', '1e6'])(
    'resolveMaxResponseBytes(%j): not a plain non-negative integer, so the default',
    (v) => {
      expect(resolveMaxResponseBytes({ [MAX_RESPONSE_BYTES_ENV_VAR]: v })).toBe(DEFAULT_MAX_RESPONSE_BYTES);
    },
  );
});
