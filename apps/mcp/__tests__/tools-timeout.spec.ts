import axios from 'axios';
import { apiTimeoutMs, searchJobs } from '../src/tools';

jest.mock('axios', () => ({
  __esModule: true,
  default: { create: jest.fn() },
}));

/**
 * Spec 10005 §4.3: the MCP server waits longer than the API's search deadline.
 * axios does not apply `timeout` under a stub adapter, so these assert the value
 * handed to the client instead of waiting for it.
 */

const VAR = 'EVER_JOBS_MCP_API_TIMEOUT_MS';
const createMock = axios.create as unknown as jest.Mock;

describe('apiTimeoutMs', () => {
  it('defaults to 150000', () => {
    expect(apiTimeoutMs({})).toBe(150000);
  });

  it('reads a positive integer', () => {
    expect(apiTimeoutMs({ [VAR]: '200000' })).toBe(200000);
    expect(apiTimeoutMs({ [VAR]: ' 200000 ' })).toBe(200000);
    expect(apiTimeoutMs({ [VAR]: '2147483647' })).toBe(2147483647);
  });

  it.each(['0', '-1', '12.5', 'abc', '', '1e5', '3000000000'])('refuses %j and names the variable', (value) => {
    expect(() => apiTimeoutMs({ [VAR]: value })).toThrow(VAR);
  });
});

describe('the timeout a tool call hands to the client', () => {
  const saved = process.env[VAR];

  beforeEach(() => {
    createMock.mockReset();
    createMock.mockReturnValue({ post: jest.fn().mockResolvedValue({ data: { jobs: [] } }) });
  });

  afterEach(() => {
    if (saved === undefined) delete process.env[VAR];
    else process.env[VAR] = saved;
  });

  it('is 150000 by default', async () => {
    delete process.env[VAR];
    await searchJobs({ query: 'engineer' });
    expect(createMock).toHaveBeenCalledWith(expect.objectContaining({ timeout: 150000 }));
  });

  it('is the value of the variable when it is set', async () => {
    process.env[VAR] = '200000';
    await searchJobs({ query: 'engineer' });
    expect(createMock).toHaveBeenCalledWith(expect.objectContaining({ timeout: 200000 }));
  });
});
