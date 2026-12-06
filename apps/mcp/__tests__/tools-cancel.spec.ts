import axios from 'axios';
import { getSalaryInsights, searchJobs, searchRemoteJobs } from '../src/tools';

jest.mock('axios', () => ({
  __esModule: true,
  default: { create: jest.fn() },
}));

/**
 * Spec 10011 §5.8 (T8): the tool call's signal reaches the API request, so a
 * cancelled call (or a closed transport) closes the API's connection.
 */

const createMock = axios.create as unknown as jest.Mock;

describe('a cancelled tool call', () => {
  let post: jest.Mock;

  beforeEach(() => {
    createMock.mockReset();
    // Like axios: rejects once the request's signal aborts.
    post = jest.fn(
      (_url: string, _body: unknown, config?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          config?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' })));
        }),
    );
    createMock.mockReturnValue({ post });
  });

  it.each([
    ['search_jobs', (signal: AbortSignal) => searchJobs({ query: 'engineer' }, signal)],
    ['search_remote_jobs', (signal: AbortSignal) => searchRemoteJobs({ query: 'engineer' }, signal)],
    ['get_salary_insights', (signal: AbortSignal) => getSalaryInsights({ query: 'engineer' }, signal)],
  ])('%s aborts its API request and fails', async (_tool, call) => {
    const ctl = new AbortController();
    const pending = call(ctl.signal);
    ctl.abort();

    await expect(pending).rejects.toThrow('Search failed');
    expect(post.mock.calls[0][2].signal).toBe(ctl.signal);
  });
});
