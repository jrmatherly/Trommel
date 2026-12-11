import 'reflect-metadata';

const mockGet = jest.fn();

jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: () => ({ get: mockGet, setHeaders: jest.fn() }),
}));

import { JobType, ScraperInputDto } from '@ever-jobs/models';
import { UsajobsService } from '../src/usajobs.service';
import searchFixture from './fixtures/usajobs-search.json';

// Synthetic fixture shaped from usajobs.types.ts and the documented search response.
const input = () =>
  new ScraperInputDto({
    searchTerm: 'specialist',
    resultsWanted: 10,
    auth: { usajobs: { apiKey: 'test-key', email: 'test@example.com' } },
  } as never);

describe('UsajobsService', () => {
  beforeEach(() => mockGet.mockReset());

  it('maps the search result rows', async () => {
    mockGet.mockResolvedValue({ data: searchFixture });

    const result = await new UsajobsService().scrape(input());

    expect(result.diagnostics).toBeUndefined();
    expect(result.jobs.map((j) => j.id)).toEqual([
      'usajobs-100001',
      'usajobs-100002',
      'usajobs-100003',
      'usajobs-100004',
    ]);
    expect(result.jobs[0].title).toBe('IT Specialist');
    expect(result.jobs[0].companyName).toBe('Synthetic Agency A');
    expect(result.jobs[0].jobUrl).toBe('https://www.usajobs.gov/job/100001');
  });

  // Spec 10066 (F18): PositionSchedule code 1 is full-time, 2 is part-time, the rest map to nothing.
  it('maps PositionSchedule to jobType and leaves isRemote null (Spec 10066)', async () => {
    mockGet.mockResolvedValue({ data: searchFixture });

    const result = await new UsajobsService().scrape(input());

    expect(result.jobs.map((j) => j.jobType)).toEqual([
      [JobType.FULL_TIME],
      [JobType.PART_TIME],
      null,
      null,
    ]);
    expect(result.jobs.map((j) => j.isRemote)).toEqual([null, null, null, null]);
  });

  it('keeps a job whose PositionSchedule has an unexpected shape (Spec 10066)', async () => {
    const data = JSON.parse(JSON.stringify(searchFixture));
    data.SearchResult.SearchResultItems[0].MatchedObjectDescriptor.PositionSchedule = 'Full-Time';
    data.SearchResult.SearchResultItems[1].MatchedObjectDescriptor.PositionSchedule = [null, { Code: '2' }];
    data.SearchResult.SearchResultItems[2].MatchedObjectDescriptor.PositionSchedule = [{ Code: 'constructor' }, { Code: ' 1 ' }];
    mockGet.mockResolvedValue({ data });

    const result = await new UsajobsService().scrape(input());

    expect(result.jobs).toHaveLength(4);
    expect(result.jobs[0].jobType).toBeNull();
    expect(result.jobs[1].jobType).toEqual([JobType.PART_TIME]);
    expect(result.jobs[2].jobType).toEqual([JobType.FULL_TIME]);
  });

  it('reports a 401 as a blocked diagnostic, not an empty board', async () => {
    mockGet.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 401'), { response: { status: 401 } }),
    );

    const result = await new UsajobsService().scrape(input());

    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('blocked');
  });
});
