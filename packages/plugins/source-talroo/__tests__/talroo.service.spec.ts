import 'reflect-metadata';

const mockGet = jest.fn();

jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: () => ({ get: mockGet, setHeaders: jest.fn() }),
}));

import { ScraperInputDto, Site } from '@ever-jobs/models';
import { TalrooService } from '../src/talroo.service';
import searchFixture from './fixtures/talroo-search.json';

// Synthetic fixture shaped from talroo.types.ts.
describe('TalrooService', () => {
  const saved = { id: process.env.TALROO_PUBLISHER_ID, pass: process.env.TALROO_PUBLISHER_PASS };

  beforeEach(() => {
    mockGet.mockReset();
    process.env.TALROO_PUBLISHER_ID = 'test-id';
    process.env.TALROO_PUBLISHER_PASS = 'test-pass';
  });

  afterAll(() => {
    if (saved.id === undefined) delete process.env.TALROO_PUBLISHER_ID;
    else process.env.TALROO_PUBLISHER_ID = saved.id;
    if (saved.pass === undefined) delete process.env.TALROO_PUBLISHER_PASS;
    else process.env.TALROO_PUBLISHER_PASS = saved.pass;
  });

  it('maps every fixture row', async () => {
    mockGet.mockResolvedValue({ data: searchFixture });

    const result = await new TalrooService().scrape(new ScraperInputDto({ searchTerm: 'agent' } as never));

    expect(result.diagnostics).toBeUndefined();
    expect(
      result.jobs.map((j) => ({ id: j.id, title: j.title, companyName: j.companyName, jobUrl: j.jobUrl, site: j.site })),
    ).toEqual(
      searchFixture.jobs.map((raw) => ({
        id: `talroo-${raw.onclick}`,
        title: raw.title,
        companyName: raw.company,
        jobUrl: raw.onclick,
        site: Site.TALROO,
      })),
    );
  });

  it('reports a failed request as a diagnostic, not an empty board', async () => {
    mockGet.mockRejectedValue(new Error('Request failed with status code 503'));

    const result = await new TalrooService().scrape(new ScraperInputDto({ searchTerm: 'agent' } as never));

    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('fetch_error');
  });
});
