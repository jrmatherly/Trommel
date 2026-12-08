import axios from 'axios';
import { getJobDetails, searchJobs, searchRemoteJobs } from '../src/tools';

jest.mock('axios', () => ({
  __esModule: true,
  default: { create: jest.fn() },
}));

/**
 * Spec 10025 §2.4 — `expiresAt` and `descriptionComplete` reach the MCP tools
 * as `expires_at` and `description_complete`, after the posting-time keys,
 * present only when the API sent them, so a job without them keeps its shape.
 */

const createMock = axios.create as unknown as jest.Mock;

function mockClient(data: unknown) {
  const client = { post: jest.fn().mockResolvedValue({ data }), get: jest.fn().mockResolvedValue({ data }) };
  createMock.mockReturnValue(client);
  return client;
}

const WITH_BOTH = {
  id: 'himalayas-1',
  title: 'Sales Engineer',
  companyName: 'LiveEO',
  jobUrl: 'https://example.com/himalayas-1',
  site: 'himalayas',
  description: 'Full text',
  descriptionComplete: true,
  datePosted: '2026-12-07',
  datePostedAt: '2026-12-07T23:10:14.000Z',
  datePostedPrecision: 'exact',
  datePostedBasis: 'timestamp',
  expiresAt: '2027-02-05T23:10:14.000Z',
};

const SNIPPET = {
  id: 'builtin-2',
  title: 'Analyst',
  companyName: 'Acme',
  jobUrl: 'https://example.com/builtin-2',
  site: 'builtin',
  description: 'Card text',
  descriptionComplete: false,
  datePosted: '2026-12-01',
};

const PLAIN = {
  id: 'lever-3',
  title: 'Operator',
  companyName: 'Acme',
  jobUrl: 'https://example.com/lever-3',
  site: 'lever',
  datePosted: '2026-09-20',
};

/** The keys every job result carried before Spec 10025, in order. */
const LEGACY_JOB_KEYS = [
  'id', 'title', 'company', 'location', 'url', 'description', 'date_posted',
  'is_remote', 'source', 'salary', 'department',
];

beforeEach(() => {
  createMock.mockReset();
});

describe('search_jobs / search_remote_jobs / get_job_details carry expires_at and description_complete (Spec 10025)', () => {
  it('search_jobs: both after the posting-time keys; false is kept; a job without them keeps its shape', async () => {
    mockClient({ jobs: [WITH_BOTH, SNIPPET, PLAIN] });
    const res = await searchJobs({ query: 'engineer' });
    const [both, snippet, plain] = res.jobs;

    expect(both).toMatchObject({ expires_at: '2027-02-05T23:10:14.000Z', description_complete: true });
    const keys = Object.keys(both);
    expect(keys.slice(keys.indexOf('date_posted_basis') + 1, keys.indexOf('is_remote'))).toEqual([
      'expires_at', 'description_complete',
    ]);

    expect(snippet.description_complete).toBe(false);
    expect(snippet).not.toHaveProperty('expires_at');

    expect(Object.keys(plain)).toEqual(LEGACY_JOB_KEYS);
  });

  it('search_remote_jobs: carries both too (it maps through the same runJobSearch)', async () => {
    mockClient({ jobs: [{ ...WITH_BOTH, isRemote: true }] });
    const res = await searchRemoteJobs({ query: 'engineer' });

    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]).toMatchObject({ expires_at: '2027-02-05T23:10:14.000Z', description_complete: true });
  });

  it('get_job_details: carries both, and omits them for a job without them', async () => {
    mockClient({ jobs: [WITH_BOTH, PLAIN] });
    await searchJobs({ query: 'engineer' });

    expect(await getJobDetails({ jobId: 'himalayas-1' })).toMatchObject({
      expires_at: '2027-02-05T23:10:14.000Z',
      description_complete: true,
    });
    const plain = await getJobDetails({ jobId: 'lever-3' });
    expect(plain).not.toHaveProperty('expires_at');
    expect(plain).not.toHaveProperty('description_complete');
  });
});
