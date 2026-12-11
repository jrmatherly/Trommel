import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { ScraperInputDto, Site } from '@ever-jobs/models';

const mockGet = jest.fn();
jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: jest.fn(() => ({ get: mockGet, setHeaders: jest.fn() })),
}));

import { StripeService } from '../src';

// Synthetic fixture in the Greenhouse board shape the service reads (Spec 10067, Task 2).
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'stripe-jobs.json'), 'utf8'));

describe('StripeService', () => {
  beforeEach(() => mockGet.mockReset());

  it('maps every fixture job', async () => {
    mockGet.mockResolvedValueOnce({ data: JSON.parse(JSON.stringify(FIXTURE)) });

    const result = await new StripeService().scrape({ siteType: [Site.STRIPE] } as ScraperInputDto);

    expect(result.diagnostics).toBeUndefined();
    expect(result.jobs.map((j) => ({ id: j.id, site: j.site, jobUrl: j.jobUrl, title: j.title }))).toEqual(
      FIXTURE.jobs.map((raw: { id: number; absolute_url: string; title: string }) => ({
        id: `stripe-${raw.id}`,
        site: Site.STRIPE,
        jobUrl: raw.absolute_url,
        title: raw.title,
      })),
    );
  });

  it('reports a failed request as a diagnostic, not an empty board', async () => {
    mockGet.mockRejectedValueOnce(new Error('Request failed with status code 503'));

    const result = await new StripeService().scrape({ siteType: [Site.STRIPE] } as ScraperInputDto);

    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('fetch_error');
  });
});
