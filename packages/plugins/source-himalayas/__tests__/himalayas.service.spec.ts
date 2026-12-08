import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';

const mockGet = jest.fn();
const mockSetHeaders = jest.fn();

jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: () => ({ get: mockGet, setHeaders: mockSetHeaders }),
}));

import { EVER_JOBS_DEFAULT_USER_AGENT, RobotsTxtCache } from '@ever-jobs/common';
import { CompensationInterval, JobPostDto, ScraperInputDto } from '@ever-jobs/models';
import { HimalayasService } from '../src/himalayas.service';
import { HimalayasApiResponse, HimalayasJob } from '../src/himalayas.types';

const fixture = (name: string): string => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

const PAGE: HimalayasApiResponse = JSON.parse(fixture('jobs-api.offset-0.2026-12-08.json'));
const ROBOTS = fixture('robots.2026-12-08.txt');

const jobFor = (slug: string): HimalayasJob => {
  const job = PAGE.jobs.find((j) => j.guid.includes(slug));
  if (!job) throw new Error(`no job ${slug}`);
  return job;
};
const ANNUAL = jobFor('cri-advantage');
const ANNUAL_NO_PAY = jobFor('liveeo');
const HOURLY = jobFor('global-app-testing');
const MONTHLY = jobFor('remopt');

const scrapeJobs = async (jobs: HimalayasJob[]): Promise<JobPostDto[]> => {
  mockGet.mockResolvedValueOnce({ data: { ...PAGE, jobs } });
  const result = await new HimalayasService().scrape(new ScraperInputDto({ resultsWanted: jobs.length } as never));
  return result.jobs;
};
const scrapeOne = async (job: HimalayasJob): Promise<JobPostDto> => (await scrapeJobs([job]))[0];

beforeEach(() => {
  mockGet.mockReset();
  mockSetHeaders.mockReset();
});

describe('HimalayasService', () => {
  it('maps the captured page with full descriptions and no skills', async () => {
    const jobs = await scrapeJobs(PAGE.jobs);

    expect(jobs).toHaveLength(4);
    for (const job of jobs) {
      expect(job.description?.length).toBeGreaterThan(1000);
      expect(job.descriptionComplete).toBe(true);
      expect(job.skills ?? undefined).toBeUndefined();
    }
  });

  it.each([
    ['annual', ANNUAL, CompensationInterval.YEARLY, 105000, 125000, 'USD'],
    ['hourly', HOURLY, CompensationInterval.HOURLY, 8, 20, 'USD'],
    ['monthly', MONTHLY, CompensationInterval.MONTHLY, 12000, 12000, 'BRL'],
  ])('reads the %s pay period from salaryPeriod', async (_period, raw, interval, min, max, currency) => {
    const job = await scrapeOne(raw);

    expect(job.compensation).toMatchObject({ interval, minAmount: min, maxAmount: max, currency });
  });

  it('maps expiryDate (epoch seconds) to expiresAt, an ISO UTC instant (Spec 10025)', async () => {
    const job = await scrapeOne(ANNUAL_NO_PAY);

    expect(ANNUAL_NO_PAY.expiryDate).toBe(1801869014);
    expect(job.expiresAt).toBe('2027-02-05T23:10:14.000Z');
  });

  it('sends every country in locationRestrictions, the first as the location (Spec 10031)', async () => {
    const job = await scrapeOne({ ...ANNUAL, locationRestrictions: ['Brazil', 'United States'] });

    expect(job.locations?.map((l) => l.country)).toEqual(['Brazil', 'United States']);
    expect(job.location?.country).toBe('Brazil');
    expect(job.location).toBe(job.locations?.[0]);
  });

  it('sends one country as both location and locations (Spec 10031)', async () => {
    const job = await scrapeOne({ ...ANNUAL, locationRestrictions: ['United States'] });

    expect(job.locations?.map((l) => l.country)).toEqual(['United States']);
    expect(job.location?.country).toBe('United States');
  });

  it('keeps a job open to every country without a country or locations (Spec 10031)', async () => {
    const job = await scrapeOne({ ...ANNUAL, locationRestrictions: [] });

    expect(job.location?.country ?? null).toBeNull();
    expect(job.locations ?? []).toEqual([]);
  });

  it('sends no expiresAt key without an expiryDate (Spec 10025)', async () => {
    const { expiryDate: _omitted, ...withoutExpiry } = ANNUAL;
    const job = await scrapeOne(withoutExpiry as HimalayasJob);

    expect(Object.keys(JSON.parse(JSON.stringify(job)))).not.toContain('expiresAt');
  });

  it('maps weekly', async () => {
    const job = await scrapeOne({ ...ANNUAL, salaryPeriod: 'weekly' });

    expect(job.compensation?.interval).toBe(CompensationInterval.WEEKLY);
  });

  it('keeps yearly when salaryPeriod is absent', async () => {
    const { salaryPeriod: _omitted, ...withoutPeriod } = ANNUAL;
    const job = await scrapeOne(withoutPeriod as HimalayasJob);

    expect(job.compensation?.interval).toBe(CompensationInterval.YEARLY);
  });

  it('leaves the interval unset for an unknown period and keeps the amounts', async () => {
    const job = await scrapeOne({ ...ANNUAL, salaryPeriod: 'fortnightly' });

    expect(job.compensation?.interval ?? null).toBeNull();
    expect(job.compensation).toMatchObject({ minAmount: 105000, maxAmount: 125000, currency: 'USD' });
  });

  it('keeps a null bound as null', async () => {
    expect((await scrapeOne(ANNUAL_NO_PAY)).compensation).toBeNull();

    const job = await scrapeOne({ ...ANNUAL, minSalary: null });
    expect(job.compensation).toMatchObject({ minAmount: null, maxAmount: 125000 });
  });

  it('sends no browser User-Agent, and requests only robots-allowed URLs', async () => {
    await scrapeJobs(PAGE.jobs);

    const headers = mockSetHeaders.mock.calls.map((call) => call[0] as Record<string, string>);
    expect(headers.some((h) => Object.keys(h).some((k) => k.toLowerCase() === 'user-agent'))).toBe(false);

    const [url, config] = mockGet.mock.calls[0];
    const requested = `${url}?${new URLSearchParams(config.params).toString()}`;
    const decision = await new RobotsTxtCache().check(requested, EVER_JOBS_DEFAULT_USER_AGENT, 'respect', async () => ({
      status: 200,
      body: ROBOTS,
    }));
    expect(decision.allowed).toBe(true);
  });

  it('reports a 503 as fetch_error, not an empty board', async () => {
    mockGet.mockRejectedValue(new Error('Request failed with status code 503'));

    const result = await new HimalayasService().scrape(new ScraperInputDto({ resultsWanted: 5 } as never));

    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('fetch_error');
  });
});
