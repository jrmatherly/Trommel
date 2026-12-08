import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import { ScraperInputDto, Site } from '@ever-jobs/models';
import { SOURCE_PLUGIN_METADATA, type IPluginMetadata } from '@ever-jobs/plugin';

const mockPost = jest.fn();
jest.mock('@ever-jobs/common', () => {
  const actual = jest.requireActual('@ever-jobs/common');
  return { ...actual, createHttpClient: jest.fn(() => ({ post: mockPost, setHeaders: jest.fn() })) };
});

import { HttpClient } from '@ever-jobs/common';
import { JoobleService } from '../src';
import { JOOBLE_CRAWL_POLICY } from '../src/jooble.constants';

// Spec 10041 — Jooble's first suite (plan 11 K2, K3). The response is synthetic,
// shaped by Jooble's REST API documentation: no live request.
const SEARCH = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'search.synthetic.json'), 'utf8'));

describe('JoobleService (Spec 10041)', () => {
  const savedKey = process.env.JOOBLE_API_KEY;
  beforeEach(() => {
    process.env.JOOBLE_API_KEY = 'test-key';
    mockPost.mockReset();
  });
  afterEach(() => {
    if (savedKey === undefined) delete process.env.JOOBLE_API_KEY;
    else process.env.JOOBLE_API_KEY = savedKey;
  });

  it('declares its keyword need, its credential and its pacing', () => {
    const meta = Reflect.getMetadata(SOURCE_PLUGIN_METADATA, JoobleService) as IPluginMetadata & { crawl?: unknown };
    expect(meta.requiresSearchTerm).toBe(true);
    expect(meta.credentials).toEqual([{ env: 'JOOBLE_API_KEY', auth: 'apiKey' }]);
    expect(meta.crawl).toEqual({ minIntervalMs: 870_000, maxQueueWaitMs: 2_000, retryStatuses: [502, 503, 504] });
  });

  it('posts keywords, location and the page to the key URL, and maps the jobs', async () => {
    mockPost.mockResolvedValue({ data: SEARCH });
    const { jobs } = await new JoobleService().scrape(
      new ScraperInputDto({ siteType: [Site.JOOBLE], searchTerm: 'engineer', location: 'Austin', resultsWanted: 20 }),
    );
    expect(mockPost).toHaveBeenCalledWith('https://jooble.org/api/test-key', {
      page: 1,
      ResultOnPage: 20,
      keywords: 'engineer',
      location: 'Austin',
    });
    expect(jobs.map((j) => [j.id, j.title, j.companyName, j.jobUrl])).toEqual([
      ['jooble-3456789012345678000', 'Senior Software Engineer', 'Example Co', 'https://jooble.org/desc/3456789012345678000'],
      ['jooble-1234', 'Product Designer', 'Other Co', 'https://jooble.org/desc/1234'],
    ]);
    expect(jobs[0].compensation?.minAmount).toBe(120000);
    expect(jobs[0].compensation?.maxAmount).toBe(150000);
  });

  it('uses the request key over the environment', async () => {
    mockPost.mockResolvedValue({ data: { totalCount: 0, jobs: [] } });
    await new JoobleService().scrape(
      new ScraperInputDto({ siteType: [Site.JOOBLE], searchTerm: 'x', auth: { jooble: { apiKey: 'request-key' } } } as never),
    );
    expect(mockPost.mock.calls[0][0]).toBe('https://jooble.org/api/request-key');
  });

  it('keeps the jobs of page 1 when page 2 is refused, and reports rate_limited', async () => {
    const page = { totalCount: 40, jobs: Array.from({ length: 20 }, (_, i) => ({ ...SEARCH.jobs[1], id: i, link: `https://jooble.org/desc/${i}` })) };
    mockPost.mockResolvedValueOnce({ data: page }).mockRejectedValueOnce(
      Object.assign(new Error('Rate-limit slot for host:jooble.org not granted within 2000ms'), { code: 'ERR_CRAWL_QUEUE_TIMEOUT' }),
    );
    const out = await new JoobleService().scrape(new ScraperInputDto({ siteType: [Site.JOOBLE], searchTerm: 'x', resultsWanted: 40 }));
    expect(out.jobs).toHaveLength(20);
    expect(out.diagnostics?.reason).toBe('rate_limited');
  });
});

describe("Jooble's pacing on a real client (Spec 10041)", () => {
  beforeEach(() => jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] }));
  afterEach(() => jest.useRealTimers());

  function client(status: number, crawl = JOOBLE_CRAWL_POLICY) {
    const http = new HttpClient({ crawl, retries: 2 });
    const sent: string[] = [];
    http.getAxiosInstance().defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      sent.push(String(config.url));
      const response = { status, statusText: String(status), headers: new AxiosHeaders(), config, data: {}, request: {} };
      if (status < 400) return response;
      throw new AxiosError(`Request failed with status code ${status}`, AxiosError.ERR_BAD_REQUEST, config, {}, response);
    };
    return { http, sent };
  }

  async function settle<T>(promise: Promise<T>, ms = 10_000): Promise<T | Error> {
    const settled = promise.catch((err: Error) => err);
    await jest.advanceTimersByTimeAsync(ms);
    return settled;
  }

  it('refuses a second request within 14.5 minutes in under 2 s, sending nothing', async () => {
    const { http, sent } = client(200);
    await settle(http.post('https://jooble.org/api/k', {}));
    const second = await settle(http.post('https://jooble.org/api/k', {}), 2_500);
    expect(second).toBeInstanceOf(Error);
    expect((second as { code?: string }).code).toBe('ERR_CRAWL_QUEUE_TIMEOUT');
    expect(sent).toHaveLength(1);
  });

  it('does not retry a 429 (a daily quota never recovers by retry)', async () => {
    // Only Jooble's retryStatuses, without its interval, which would refuse a retry anyway. Its own
    // host: the host limiter is shared by the process, and jooble.org's interval runs from the test above.
    const { http, sent } = client(429, { retryStatuses: JOOBLE_CRAWL_POLICY.retryStatuses });
    const result = await settle(http.post('https://quota.example.com/api/k', {}), 60_000);
    expect(result).toBeInstanceOf(Error);
    expect(sent).toHaveLength(1);
  });
});
