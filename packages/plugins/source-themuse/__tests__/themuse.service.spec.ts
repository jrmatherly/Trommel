import 'reflect-metadata';

const mockGet = jest.fn();

jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: () => ({ get: mockGet, setHeaders: jest.fn() }),
}));

import { ScraperInputDto, Site } from '@ever-jobs/models';
import { TheMuseService } from '../src/themuse.service';
import searchFixture from './fixtures/themuse-search.json';

// Synthetic fixture shaped from themuse.types.ts.
describe('TheMuseService', () => {
  beforeEach(() => mockGet.mockReset());

  it('maps every fixture row', async () => {
    mockGet.mockResolvedValue({ data: searchFixture });

    const result = await new TheMuseService().scrape(new ScraperInputDto({} as never));

    expect(result.diagnostics).toBeUndefined();
    expect(
      result.jobs.map((j) => ({ id: j.id, title: j.title, companyName: j.companyName, jobUrl: j.jobUrl, site: j.site })),
    ).toEqual(
      searchFixture.results.map((raw) => ({
        id: `themuse-${raw.id}`,
        title: raw.name,
        companyName: raw.company.name,
        jobUrl: raw.refs.landing_page,
        site: Site.THEMUSE,
      })),
    );
  });

  it('reports a failed request as a diagnostic, not an empty board', async () => {
    mockGet.mockRejectedValue(new Error('Request failed with status code 503'));

    const result = await new TheMuseService().scrape(new ScraperInputDto({} as never));

    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('fetch_error');
  });
});
