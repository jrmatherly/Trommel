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
import { JobPostDto, ScraperInputDto } from '@ever-jobs/models';
import { DribbbleService } from '../src/dribbble.service';

const fixture = (name: string): string => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

const LIST = fixture('jobs.2026-12-08.html');
const ROBOTS = fixture('robots.2026-12-08.txt');

const scrape = async (html: string, resultsWanted = 100) => {
  mockGet.mockResolvedValueOnce({ data: html });
  return new DribbbleService().scrape(new ScraperInputDto({ resultsWanted } as never));
};

const byId = (jobs: JobPostDto[], id: string): JobPostDto => {
  const job = jobs.find((j) => j.id === `dribbble-${id}`);
  if (!job) throw new Error(`no card ${id}`);
  return job;
};

beforeEach(() => {
  mockGet.mockReset();
  mockSetHeaders.mockReset();
});

describe('DribbbleService', () => {
  it('parses every card of the job list', async () => {
    const { jobs, diagnostics } = await scrape(LIST);

    expect(diagnostics).toBeUndefined();
    expect(jobs).toHaveLength(40);
    for (const job of jobs) {
      expect(job.id).toMatch(/^dribbble-\d+$/);
      expect(job.jobUrl).toMatch(/^https:\/\/dribbble\.com\/jobs\/\d+-[^?]+$/);
      expect(job.title).toBeTruthy();
      expect(job.companyName).toBeTruthy();
      expect(job.description ?? null).toBeNull();
      expect(job.descriptionComplete ?? undefined).toBeUndefined();
    }

    expect(byId(jobs, '256418')).toMatchObject({
      title: 'Product Design Lead',
      companyName: 'AirOps',
      jobUrl: 'https://dribbble.com/jobs/256418-Product-Design-Lead',
      isRemote: false,
    });
    expect(byId(jobs, '256418').location?.city).toBe('New York City');
  });

  it('reads a featured card and its Remote label', async () => {
    const { jobs } = await scrape(LIST);

    expect(byId(jobs, '309878')).toMatchObject({ title: 'UI & Visual Designer', companyName: 'CRAE GROUP', isRemote: true });
  });

  it('bounds the result to resultsWanted', async () => {
    const { jobs } = await scrape(LIST, 5);

    expect(jobs).toHaveLength(5);
  });

  it('emits only robots-allowed job URLs and sends no browser User-Agent', async () => {
    const { jobs } = await scrape(LIST);

    for (const job of jobs) {
      const decision = await new RobotsTxtCache().check(job.jobUrl, EVER_JOBS_DEFAULT_USER_AGENT, 'respect', async () => ({
        status: 200,
        body: ROBOTS,
      }));
      expect(decision.allowed).toBe(true);
    }
    const headers = mockSetHeaders.mock.calls.map((call) => call[0] as Record<string, string>);
    expect(headers.some((h) => Object.keys(h).some((k) => k.toLowerCase() === 'user-agent'))).toBe(false);
  });

  it('keeps the whole description on the __NEXT_DATA__ path', async () => {
    // No live page serves __NEXT_DATA__ (Spec 10017 §3.3); this job has the shape the plugin's reader expects.
    const description = `<p>${'Design systems and prototypes. '.repeat(65)}</p>`;
    const nextData = { props: { pageProps: { jobs: [{ id: 42, title: 'Product Designer', url: '42-Product-Designer', description }] } } };
    const html = `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(nextData)}</script></body></html>`;

    const { jobs } = await scrape(html);

    expect(jobs).toHaveLength(1);
    expect(jobs[0].description?.length).toBeGreaterThanOrEqual(2000);
    expect(jobs[0].descriptionComplete).toBe(true);
  });

  it('reports a 503 as fetch_error, not an empty board', async () => {
    mockGet.mockRejectedValue(new Error('Request failed with status code 503'));

    const result = await new DribbbleService().scrape(new ScraperInputDto({ resultsWanted: 5 } as never));

    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('fetch_error');
  });
});
