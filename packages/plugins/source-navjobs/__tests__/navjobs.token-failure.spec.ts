/**
 * Spec 10045 — a failed public-token fetch is reported as a diagnostic, not only
 * through the plugin's error line, which the API's logger prints at debug during a scrape.
 */
import 'reflect-metadata';
import { ScraperInputDto } from '@ever-jobs/models';

const mockGet = jest.fn();
jest.mock('@ever-jobs/common', () => {
  const actual = jest.requireActual('@ever-jobs/common');
  return {
    ...actual,
    createHttpClient: jest.fn(() => ({ get: mockGet, post: jest.fn(), setHeaders: jest.fn() })),
  };
});

import { NavJobsService } from '../src/navjobs.service';

describe('NavJobsService — token failure (Spec 10045)', () => {
  const saved = process.env.NAVJOBS_TOKEN;
  afterEach(() => {
    if (saved === undefined) delete process.env.NAVJOBS_TOKEN;
    else process.env.NAVJOBS_TOKEN = saved;
    mockGet.mockReset();
  });

  it('returns fetch_error "no access token" when the public token cannot be fetched', async () => {
    delete process.env.NAVJOBS_TOKEN;
    mockGet.mockRejectedValueOnce(new Error('Request failed with status code 503'));
    const service = new NavJobsService();
    jest.spyOn((service as any).logger, 'error').mockImplementation(() => undefined);

    const out = await service.scrape(new ScraperInputDto({ searchTerm: 'sykepleier' }));

    expect(out.jobs).toEqual([]);
    expect(out.diagnostics).toEqual(expect.objectContaining({ reason: 'fetch_error', detail: 'no access token' }));
  });
});
