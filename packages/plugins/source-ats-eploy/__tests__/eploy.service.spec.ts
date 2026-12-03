import 'reflect-metadata';

const mockRequest = jest.fn();

jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: () => ({ get: mockRequest, post: mockRequest, setHeaders: jest.fn() }),
  randomSleep: jest.fn().mockResolvedValue(undefined),
  BrowserPool: { getPage: jest.fn().mockRejectedValue(new Error('no browser in unit tests')), navigate: jest.fn() },
}));

import { ScraperInputDto } from '@ever-jobs/models';
import { EployService } from '../src/eploy.service';

// SEC-19: a failed request must stay distinguishable from an empty board.
describe('EployService failure diagnostics', () => {
  it('eploy: a request that fails with a 503 is reported as one diagnostic, not as an empty board', async () => {
    mockRequest.mockRejectedValue(new Error('Request failed with status code 503'));

    const result = await new EployService().scrape(new ScraperInputDto({ searchTerm: 'engineer', companyUrl: 'https://jobs.example.com' } as never));

    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('fetch_error');
    expect(result.diagnostics?.detail).toContain('503');
  });
});
