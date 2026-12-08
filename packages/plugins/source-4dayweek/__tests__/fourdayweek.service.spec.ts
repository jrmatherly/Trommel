import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';

const mockGet = jest.fn();

jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: () => ({ get: mockGet }),
}));

import { EVER_JOBS_DEFAULT_USER_AGENT, HostCoolingDownError, RobotsTxtCache } from '@ever-jobs/common';
import { SOURCE_PLUGIN_METADATA } from '@ever-jobs/plugin';
import { CompensationInterval, DescriptionFormat, JobPostDto, ScraperInputDto, Site } from '@ever-jobs/models';
import { FourDayWeekService } from '../src/fourdayweek.service';
import { FOURDAYWEEK_MAX_PAGES } from '../src/fourdayweek.constants';

/** Captures of 2026-12-08 (Spec 10027 §2), trimmed to two jobs a page. */
const fixture = (name: string): string => readFileSync(join(__dirname, 'fixtures', name), 'utf8');
type Page = { data: Record<string, any>[]; page: number; limit: number; total: number; has_more: boolean };
const ENGINEER: Page = JSON.parse(fixture('v2-jobs.q-engineer.2026-12-08.json'));
const SALARY: Page = JSON.parse(fixture('v2-jobs.remote-salary.2026-12-08.json'));
const BLOOMREACH_PAGE = JSON.parse(fixture('job-page.bloomreach.jsonld.2026-12-08.json'));
const ROBOTS = fixture('robots.2026-12-08.txt');

const V2_URL = 'https://4dayweek.io/api/v2/jobs';

const jobFor = (page: Page, slug: string): Record<string, any> => {
  const job = page.data.find((j) => String(j.url).includes(slug));
  if (!job) throw new Error(`no job ${slug}`);
  return job;
};
const ML_ENGINEER = jobFor(ENGINEER, 'machine-learning-engineer-at-opendoor');
const QUALITY = jobFor(ENGINEER, 'quality-supervisor-mechanical-inspection');
const NETFLIX = jobFor(SALARY, 'netflix');
const BLOOMREACH = jobFor(SALARY, 'bloomreach');

const page = (data: Record<string, any>[], hasMore = false, n = 1): { data: Page } => ({
  data: { data, page: n, limit: data.length, total: 19125, has_more: hasMore },
});
const input = (fields: Record<string, unknown> = {}) => new ScraperInputDto({ resultsWanted: 5, ...fields } as never);
const scrape = (fields: Record<string, unknown> = {}) => new FourDayWeekService().scrape(input(fields));
const scrapeOne = async (job: Record<string, any>, fields: Record<string, unknown> = {}): Promise<JobPostDto> => {
  mockGet.mockResolvedValueOnce(page([job]));
  const result = await scrape({ resultsWanted: 1, ...fields });
  expect(result.jobs).toHaveLength(1);
  return result.jobs[0];
};
const robotsAllow = async (url: string): Promise<boolean> =>
  (
    await new RobotsTxtCache().check(url, EVER_JOBS_DEFAULT_USER_AGENT, 'respect', async () => ({
      status: 200,
      body: ROBOTS,
    }))
  ).allowed;
const requestedUrl = (call: unknown[]): string => {
  const [url, config] = call as [string, { params?: Record<string, unknown> }];
  const params = new URLSearchParams(
    Object.entries(config?.params ?? {}).map(([k, v]) => [k, String(v)] as [string, string]),
  ).toString();
  return params ? `${url}?${params}` : url;
};
const httpError = (status: number): Error =>
  Object.assign(new Error(`Request failed with status code ${status}`), { response: { status } });

beforeEach(() => mockGet.mockReset());

describe('FourDayWeekService (Spec 10027)', () => {
  describe('requests', () => {
    it('asks v2 for the keyword as q, page 1 and limit = resultsWanted, with no User-Agent header', async () => {
      mockGet.mockResolvedValueOnce(page(ENGINEER.data));

      await scrape({ searchTerm: ' engineer ', resultsWanted: 5 });

      expect(mockGet).toHaveBeenCalledTimes(1);
      const [url, config] = mockGet.mock.calls[0];
      expect(url).toBe(V2_URL);
      expect(config.params).toEqual({ page: 1, limit: 5, q: 'engineer' });
      const headers = (config.headers ?? {}) as Record<string, string>;
      expect(Object.keys(headers).some((k) => k.toLowerCase() === 'user-agent')).toBe(false);
    });

    it('caps limit at 100 and sends no q without a search term', async () => {
      mockGet.mockResolvedValueOnce(page(ENGINEER.data));

      await scrape({ resultsWanted: 250 });

      expect(mockGet.mock.calls[0][1].params).toEqual({ page: 1, limit: 100 });
    });

    it('requests only URLs the captured robots.txt allows under respect; the legacy path is refused', async () => {
      mockGet.mockResolvedValueOnce(page([ML_ENGINEER], true, 1)).mockResolvedValueOnce(page([QUALITY], false, 2));

      await scrape({ searchTerm: 'engineer', resultsWanted: 2 });

      expect(mockGet).toHaveBeenCalledTimes(2);
      for (const call of mockGet.mock.calls) {
        expect(await robotsAllow(requestedUrl(call))).toBe(true);
      }
      expect(await robotsAllow('https://4dayweek.io/api/jobs')).toBe(false);
    });

    it('declares one request a second, one at a time', () => {
      const manifest = Reflect.getMetadata(SOURCE_PLUGIN_METADATA, FourDayWeekService);

      expect(manifest).toMatchObject({ site: Site.FOURDAYWEEK, crawl: { maxConcurrentPerHost: 1, minIntervalMs: 1000 } });
      expect(manifest.crawl.userAgentMode).toBeUndefined();
    });
  });

  describe('mapping', () => {
    it('maps a captured job', async () => {
      const job = await scrapeOne(ML_ENGINEER);

      expect(job).toMatchObject({
        id: '4dayweek-01a24999-cf94-7b76-98ed-844823c60e44',
        title: 'Machine Learning Engineer',
        jobUrl: 'https://4dayweek.io/job/machine-learning-engineer-at-opendoor-c5b4dd4f',
        companyName: 'Opendoor',
        companyLogo: 'https://media.4dayweek.io/files/1776321069915_b3082ddb198f332d.jpg',
        companyUrl: 'https://www.opendoor.com',
        datePosted: '2026-12-06',
        isRemote: false,
        workFromHomeType: 'Hybrid',
        site: Site.FOURDAYWEEK,
        compensation: null,
      });
      expect(job.location).toMatchObject({ city: 'Toronto', state: 'Ontario', country: 'Canada' });
      expect(job.locations).toHaveLength(1);
    });

    it('sends the Markdown description whole, marked complete', async () => {
      const job = await scrapeOne(ML_ENGINEER);

      expect(job.description).toBe(ML_ENGINEER.description);
      expect(job.description?.startsWith('**About Opendoor**')).toBe(true);
      expect(job.descriptionComplete).toBe(true);
    });

    it('strips the Markdown under descriptionFormat plain', async () => {
      const job = await scrapeOne(ML_ENGINEER, { descriptionFormat: DescriptionFormat.PLAIN });

      expect(job.description?.startsWith('About Opendoor')).toBe(true);
      expect(job.description).not.toContain('**');
      expect(job.descriptionComplete).toBe(true);
    });

    it('takes skills from skills, stack and tools, without duplicates', async () => {
      const job = await scrapeOne({
        ...ML_ENGINEER,
        tools: [...ML_ENGINEER.tools, { name: 'python', slug: 'python' }, { name: ' ', slug: 'blank' }],
      });

      expect(job.skills).toEqual([
        'Design Reviews',
        'Distributed Systems',
        'Machine Learning',
        'Model Monitoring',
        'Statistics',
        'System Design',
        'Python',
        'Airflow',
        'Delta Lake',
        'Kafka',
        'MLflow',
        'Redis',
        'Spark',
        'gRPC',
      ]);
    });

    it('sends skills null when the job lists none', async () => {
      const { skills: _s, stack: _st, tools: _t, ...bare } = ML_ENGINEER;

      expect((await scrapeOne(bare)).skills ?? null).toBeNull();
    });

    it.each([
      ['remote', NETFLIX, true, 'Remote'],
      ['hybrid', ML_ENGINEER, false, 'Hybrid'],
      ['onsite', QUALITY, false, 'On Site'],
    ])('reads work_arrangement %s', async (_mode, raw, isRemote, workFromHomeType) => {
      const job = await scrapeOne(raw);

      expect(job.isRemote).toBe(isRemote);
      expect(job.workFromHomeType).toBe(workFromHomeType);
    });

    it('keeps a country-only remote location', async () => {
      const job = await scrapeOne(NETFLIX);

      expect(job.location).toMatchObject({ country: 'United States' });
      expect(job.location?.city ?? null).toBeNull();
    });

    it('takes the primary location first', async () => {
      const job = await scrapeOne({
        ...QUALITY,
        locations: [
          { city: 'Austin', state: 'Texas', country: 'United States', is_primary: false },
          { ...QUALITY.locations[0] },
          { work_arrangement: 'onsite' },
        ],
      });

      expect(job.location).toMatchObject({ city: 'Tupelo' });
      expect(job.locations).toHaveLength(2);
    });
  });

  describe('compensation (the response is in cents, Spec 10027 §2)', () => {
    it('matches the job page for the Bloomreach job', async () => {
      const job = await scrapeOne(BLOOMREACH);

      expect(BLOOMREACH.salary_min).toBe(130000000);
      expect(job.compensation).toMatchObject({
        interval: CompensationInterval.YEARLY,
        minAmount: BLOOMREACH_PAGE.baseSalary.value.minValue,
        maxAmount: BLOOMREACH_PAGE.baseSalary.value.maxValue,
        currency: BLOOMREACH_PAGE.baseSalary.currency,
      });
      expect(job.compensation).toMatchObject({ minAmount: 1300000, maxAmount: 1630000, currency: 'EUR' });
    });

    it('maps the USD job', async () => {
      expect((await scrapeOne(NETFLIX)).compensation).toMatchObject({
        interval: CompensationInterval.YEARLY,
        minAmount: 900000,
        maxAmount: 1800000,
        currency: 'USD',
      });
    });

    it.each([
      ['month', CompensationInterval.MONTHLY],
      ['hour', CompensationInterval.HOURLY],
    ])('reads salary_period %s', async (period, interval) => {
      expect((await scrapeOne({ ...NETFLIX, salary_period: period })).compensation?.interval).toBe(interval);
    });

    it('keeps the amounts with interval null for an unknown period', async () => {
      const job = await scrapeOne({ ...NETFLIX, salary_period: 'fortnight' });

      expect(job.compensation?.interval ?? null).toBeNull();
      expect(job.compensation).toMatchObject({ minAmount: 900000, maxAmount: 1800000 });
    });

    it('keeps a missing bound as null', async () => {
      const { salary_max: _omitted, ...minOnly } = NETFLIX;

      expect((await scrapeOne(minOnly)).compensation).toMatchObject({ minAmount: 900000, maxAmount: null });
    });
  });

  describe('paging', () => {
    it('reads the next page with the same limit while has_more, up to resultsWanted, skipping a repeated id', async () => {
      mockGet
        .mockResolvedValueOnce(page([ML_ENGINEER, QUALITY], true, 1))
        .mockResolvedValueOnce(page([QUALITY, NETFLIX], true, 2))
        .mockResolvedValueOnce(page([BLOOMREACH], false, 3));

      const result = await scrape({ resultsWanted: 4 });

      expect(mockGet.mock.calls.map((c) => c[1].params)).toEqual([
        { page: 1, limit: 4 },
        { page: 2, limit: 4 },
        { page: 3, limit: 4 },
      ]);
      expect(result.jobs.map((j) => j.title)).toEqual([
        ML_ENGINEER.title,
        QUALITY.title,
        NETFLIX.title,
        BLOOMREACH.title,
      ]);
      expect(result.diagnostics).toBeUndefined();
    });

    it('stops when a page with has_more adds no new id', async () => {
      mockGet.mockResolvedValue(page([ML_ENGINEER, QUALITY], true, 1));

      const result = await scrape({ resultsWanted: 10 });

      expect(mockGet).toHaveBeenCalledTimes(2);
      expect(result.jobs).toHaveLength(2);
    });

    it('reads at most FOURDAYWEEK_MAX_PAGES pages', async () => {
      let n = 0;
      mockGet.mockImplementation(async () => page([{ ...ML_ENGINEER, id: `untitled-${++n}`, title: '' }], true, n));

      const result = await scrape({ resultsWanted: 10 });

      expect(mockGet).toHaveBeenCalledTimes(FOURDAYWEEK_MAX_PAGES);
      expect(result.jobs).toEqual([]);
    });

    it('stops when has_more is false', async () => {
      mockGet.mockResolvedValueOnce(page([ML_ENGINEER], false, 1));

      const result = await scrape({ resultsWanted: 10 });

      expect(mockGet).toHaveBeenCalledTimes(1);
      expect(result.jobs).toHaveLength(1);
    });

    it('stops at resultsWanted without another request', async () => {
      mockGet.mockResolvedValueOnce(page([ML_ENGINEER, QUALITY], true, 1));

      const result = await scrape({ resultsWanted: 1 });

      expect(mockGet).toHaveBeenCalledTimes(1);
      expect(result.jobs).toHaveLength(1);
    });
  });

  describe('failures', () => {
    it('reports a 429 as fetch_error', async () => {
      mockGet.mockRejectedValueOnce(httpError(429));

      const result = await scrape();

      expect(result.jobs).toEqual([]);
      expect(result.diagnostics?.reason).toBe('fetch_error');
    });

    it("reports the crawl policy's hold-back as rate_limited", async () => {
      mockGet.mockRejectedValueOnce(new HostCoolingDownError('4dayweek.io', 120000, 429));

      expect((await scrape()).diagnostics?.reason).toBe('rate_limited');
    });

    it('reports a 503 as fetch_error, not an empty board', async () => {
      mockGet.mockRejectedValueOnce(httpError(503));

      const result = await scrape();

      expect(result.jobs).toEqual([]);
      expect(result.diagnostics?.reason).toBe('fetch_error');
    });

    it('keeps the first page when the second fails', async () => {
      mockGet.mockResolvedValueOnce(page([ML_ENGINEER], true, 1)).mockRejectedValueOnce(httpError(503));

      const result = await scrape({ resultsWanted: 5 });

      expect(result.jobs.map((j) => j.title)).toEqual([ML_ENGINEER.title]);
      expect(result.diagnostics?.reason).toBe('fetch_error');
    });

    it('reports a body without a data array as unknown', async () => {
      mockGet.mockResolvedValueOnce({ data: { error: 'nope' } });

      const result = await scrape();

      expect(result.jobs).toEqual([]);
      expect(result.diagnostics).toMatchObject({ reason: 'unknown', detail: 'unexpected response shape' });
    });
  });
});
