import 'reflect-metadata';

const mockGet = jest.fn();

jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: () => ({ get: mockGet, setHeaders: jest.fn() }),
}));

import { ScraperInputDto } from '@ever-jobs/models';
import { CareerJetService } from '../src/careerjet.service';

const input = () =>
  new ScraperInputDto({ searchTerm: 'node', resultsWanted: 2, auth: { careerjet: { affId: 'test-aff' } } } as never);

const page = (urls: string[]) => ({
  data: { type: 'JOBS', hits: urls.length, pages: 1, jobs: urls.map((url) => ({ url, title: 'Engineer', company: 'Acme' })) },
});

describe('CareerJetService', () => {
  beforeEach(() => mockGet.mockReset());

  it('careerjet: every job has a non-empty id, the same on a second parse and different for two urls', async () => {
    const urls = ['https://jobs.example.com/a', 'https://jobs.example.com/b'];
    mockGet.mockResolvedValue(page(urls));

    const first = await new CareerJetService().scrape(input());
    const second = await new CareerJetService().scrape(input());

    const ids = first.jobs.map((j) => j.id);
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(id).toMatch(/^careerjet-[0-9a-f]{16}$/);
    expect(second.jobs.map((j) => j.id)).toEqual(ids);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('reports a failed request as a diagnostic', async () => {
    mockGet.mockRejectedValue(new Error('Request failed with status code 503'));
    const result = await new CareerJetService().scrape(input());
    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('fetch_error');
  });
});
