import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';

const mockGet = jest.fn();
const mockSetHeaders = jest.fn();

jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: () => ({ get: mockGet, setHeaders: mockSetHeaders }),
}));

import { ScraperInputDto } from '@ever-jobs/models';
import { JobstreetService } from '../src/jobstreet.service';
import { JobstreetJob } from '../src/jobstreet.types';

// Every jobstreet request answered a Cloudflare challenge on 2026-12-08 (Spec 10017 §3.2),
// so the jobs below follow the plugin's own JobstreetJob type, not a capture.
const CHALLENGE = readFileSync(join(__dirname, 'fixtures', 'search-challenge.2026-12-08.html'), 'utf8');

const FULL = '<p>We are hiring a backend engineer.</p><ul><li>Build services in Go</li><li>Own the Postgres schema</li></ul>';
const TEASER = 'We are hiring a backend engineer.';
const base: JobstreetJob = { id: 81234567, title: 'Backend Engineer', companyName: 'Acme' };

const scrapeOne = async (raw: JobstreetJob) => {
  mockGet.mockResolvedValueOnce({ data: { data: [raw] } });
  const result = await new JobstreetService().scrape(new ScraperInputDto({ resultsWanted: 5 } as never));
  return result.jobs[0];
};

beforeEach(() => {
  mockGet.mockReset();
  mockSetHeaders.mockReset();
});

describe('JobstreetService', () => {
  it('sends the description over the teaser, marked as not known to be the full text', async () => {
    const job = await scrapeOne({ ...base, teaser: TEASER, description: FULL });

    expect(job.description).toContain('Own the Postgres schema');
    expect(job.descriptionComplete).toBe(false);
  });

  it('falls back to the teaser, marked incomplete', async () => {
    const job = await scrapeOne({ ...base, teaser: TEASER });

    expect(job.description).toContain(TEASER);
    expect(job.descriptionComplete).toBe(false);
  });

  it('treats an empty description as absent', async () => {
    const job = await scrapeOne({ ...base, teaser: TEASER, description: '' });

    expect(job.description).toContain(TEASER);
  });

  it('leaves the flag unset without a description', async () => {
    const job = await scrapeOne(base);

    expect(job.description).toBeNull();
    expect(job.descriptionComplete ?? undefined).toBeUndefined();
  });

  it('sends no browser User-Agent', async () => {
    await scrapeOne(base);

    const headers = mockSetHeaders.mock.calls.map((call) => call[0] as Record<string, string>);
    expect(headers.some((h) => Object.keys(h).some((k) => k.toLowerCase() === 'user-agent'))).toBe(false);
  });

  it('reports the Cloudflare challenge as blocked', async () => {
    mockGet.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 403'), { response: { status: 403, data: CHALLENGE } }),
    );

    const result = await new JobstreetService().scrape(new ScraperInputDto({ resultsWanted: 5 } as never));

    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('blocked');
  });

  it('reports a 503 as fetch_error, not an empty board', async () => {
    mockGet.mockRejectedValue(new Error('Request failed with status code 503'));

    const result = await new JobstreetService().scrape(new ScraperInputDto({ resultsWanted: 5 } as never));

    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('fetch_error');
  });
});
