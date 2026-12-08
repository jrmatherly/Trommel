/**
 * Spec 10045 — a failed OAuth token fetch is reported as a diagnostic, not only
 * through the plugin's error line, which the API's logger prints at debug during a scrape.
 */
import 'reflect-metadata';
import { ScraperInputDto } from '@ever-jobs/models';

const mockPost = jest.fn();
jest.mock('@ever-jobs/common', () => {
  const actual = jest.requireActual('@ever-jobs/common');
  return {
    ...actual,
    createHttpClient: jest.fn(() => ({ get: jest.fn(), post: mockPost, setHeaders: jest.fn() })),
  };
});

import { FranceTravailService } from '../src/francetravail.service';

describe('FranceTravailService — token failure (Spec 10045)', () => {
  const saved = { id: process.env.FRANCETRAVAIL_CLIENT_ID, secret: process.env.FRANCETRAVAIL_CLIENT_SECRET };
  afterEach(() => {
    for (const [name, value] of [
      ['FRANCETRAVAIL_CLIENT_ID', saved.id],
      ['FRANCETRAVAIL_CLIENT_SECRET', saved.secret],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    mockPost.mockReset();
  });

  it('returns fetch_error "no access token" when the token request fails', async () => {
    process.env.FRANCETRAVAIL_CLIENT_ID = 'id';
    process.env.FRANCETRAVAIL_CLIENT_SECRET = 'secret';
    mockPost.mockRejectedValueOnce(new Error('Request failed with status code 401'));
    const service = new FranceTravailService();
    jest.spyOn((service as any).logger, 'error').mockImplementation(() => undefined);

    const out = await service.scrape(new ScraperInputDto({ searchTerm: 'développeur' }));

    expect(out.jobs).toEqual([]);
    expect(out.diagnostics).toEqual(expect.objectContaining({ reason: 'fetch_error', detail: 'no access token' }));
  });
});
