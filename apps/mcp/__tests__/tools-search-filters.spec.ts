import axios from 'axios';
import {
  MCP_MAX_LOCATIONS,
  MCP_REQUEST_KEYS_ENV_VAR,
  buildSearchRequestBody,
  cleanList,
  getSalaryInsights,
  requireQuery,
  searchJobs,
  searchRemoteJobs,
} from '../src/tools';

jest.mock('axios', () => ({
  __esModule: true,
  default: { create: jest.fn() },
}));

/**
 * Spec 1700 — the MCP `search_jobs` tool forwards `locations` and the
 * exclusion filters, and a plain search body stays byte-identical.
 */

const createMock = axios.create as unknown as jest.Mock;

function mockClient(data: unknown) {
  const client = { post: jest.fn().mockResolvedValue({ data }), get: jest.fn() };
  createMock.mockReturnValue(client);
  return client;
}

let savedStyle: string | undefined;
beforeEach(() => {
  savedStyle = process.env[MCP_REQUEST_KEYS_ENV_VAR];
  delete process.env[MCP_REQUEST_KEYS_ENV_VAR];
  createMock.mockReset();
});
afterEach(() => {
  if (savedStyle === undefined) delete process.env[MCP_REQUEST_KEYS_ENV_VAR];
  else process.env[MCP_REQUEST_KEYS_ENV_VAR] = savedStyle;
});

describe('buildSearchRequestBody — Spec 1700', () => {
  it('adds nothing for a plain search', () => {
    expect(buildSearchRequestBody({ query: 'x', location: 'Berlin' })).toEqual({
      searchTerm: 'x',
      location: 'Berlin',
      siteType: undefined,
      companySlug: undefined,
      resultsWanted: 20,
      siteCategories: ['job-board', 'niche', 'regional', 'remote', 'government', 'freelance', 'company'],
    });
  });

  it.each(['camel', 'snake', 'both'] as const)('sends locations in the %s style', (style) => {
    const body = buildSearchRequestBody({ query: 'x', locations: ['A', 'B'] }, style);
    expect(body.locations).toEqual(['A', 'B']);
  });

  it('sends camelCase exclusion keys by default', () => {
    const body = buildSearchRequestBody({
      query: 'x',
      excludeTitleTerms: ['senior'],
      excludeKeywords: ['polygraph'],
      excludePresets: ['security_clearance'],
    });
    expect(body).toMatchObject({
      excludeTitleTerms: ['senior'],
      excludeKeywords: ['polygraph'],
      excludePresets: ['security_clearance'],
    });
    expect(body).not.toHaveProperty('exclude_title_terms');
  });

  it('mirrors them in snake_case and sends both in "both"', () => {
    const params = { query: 'x', excludeTitleTerms: ['senior'], excludePresets: ['security_clearance'] };
    expect(buildSearchRequestBody(params, 'snake')).toMatchObject({
      exclude_title_terms: ['senior'],
      exclude_presets: ['security_clearance'],
    });
    expect(buildSearchRequestBody(params, 'snake')).not.toHaveProperty('excludeTitleTerms');
    expect(buildSearchRequestBody(params, 'both')).toMatchObject({
      excludeTitleTerms: ['senior'],
      exclude_title_terms: ['senior'],
    });
  });

  it('omits empty or blank lists', () => {
    const body = buildSearchRequestBody({ query: 'x', locations: [], excludeTitleTerms: ['  '], excludeKeywords: [] });
    expect(body).not.toHaveProperty('locations');
    expect(body).not.toHaveProperty('excludeTitleTerms');
    expect(body).not.toHaveProperty('excludeKeywords');
  });

  it('drops unknown presets so the search is not rejected', () => {
    const body = buildSearchRequestBody({ query: 'x', excludePresets: ['nope', 'SECURITY_CLEARANCE'] });
    expect(body.excludePresets).toEqual(['security_clearance']);
    expect(buildSearchRequestBody({ query: 'x', excludePresets: ['nope'] })).not.toHaveProperty('excludePresets');
  });

  it('accepts a bare string where a list is expected', () => {
    const body = buildSearchRequestBody({ query: 'x', locations: 'Berlin' as unknown as string[] });
    expect(body.locations).toEqual(['Berlin']);
  });

  it('cuts lists to what the API accepts', () => {
    const many = Array.from({ length: 30 }, (_, i) => `C${i}`);
    expect((buildSearchRequestBody({ query: 'x', locations: many }).locations as string[]).length).toBe(
      MCP_MAX_LOCATIONS,
    );
    expect(cleanList(['ok', 'x'.repeat(101), 7, ''], 50, 100)).toEqual(['ok']);
  });
});

describe('searchJobs — Spec 1700', () => {
  it('posts locations and exclusions, and reports the excluded count', async () => {
    const client = mockClient({ jobs: [], exclusion_metrics: { excluded_count: 4 } });

    const out = await searchJobs({ query: 'x', locations: ['A', 'B'], excludePresets: ['security_clearance'] });

    expect(client.post).toHaveBeenCalledWith(
      '/api/jobs/search?diagnostics=true',
      expect.objectContaining({ locations: ['A', 'B'], excludePresets: ['security_clearance'] }),
      { signal: undefined },
    );
    expect(out.excluded).toBe(4);
  });

  it('keeps the previous response shape without exclusions', async () => {
    mockClient({ jobs: [] });
    const out = await searchJobs({ query: 'x', locations: ['A', 'B'] });
    expect(out).not.toHaveProperty('excluded');
  });

  it('reports 0 when the server returns no metrics', async () => {
    mockClient({ jobs: [] });
    const out = await searchJobs({ query: 'x', excludeTitleTerms: ['senior'] });
    expect(out.excluded).toBe(0);
  });
});

describe('Spec 10065 — a required query', () => {
  it.each([[undefined], [{}], [{ query: '  ' }], [{ query: 7 }], ['nurse']])('refuses %p', (args) => {
    expect(() => requireQuery(args)).toThrow(/query is required/);
  });

  it('returns the trimmed query', () => {
    expect(requireQuery({ query: ' nurse ' })).toBe('nurse');
  });

  it.each([
    ['search_jobs', () => searchJobs({ query: '' })],
    ['search_remote_jobs', () => searchRemoteJobs({ query: ' ' })],
    ['get_salary_insights', () => getSalaryInsights({ query: '' })],
  ])('%s with a blank query sends no request', async (_tool, call) => {
    const client = mockClient({ jobs: [] });
    await expect(call()).rejects.toThrow(/query is required/);
    expect(client.post).not.toHaveBeenCalled();
  });

  it.each([
    ['a company', { query: ' ', company: 'stripe' }],
    ['a source', { query: '', source: 'remotive' }],
  ])('lists every job when %s is named and the query is blank', async (_what, params) => {
    const client = mockClient({ jobs: [] });
    await searchJobs(params);
    expect(client.post).toHaveBeenCalledTimes(1);
    expect(client.post.mock.calls[0][1].searchTerm).toBe('');
  });

  it('searches for the trimmed query', async () => {
    const client = mockClient({ jobs: [] });
    const out = await searchJobs({ query: ' nurse ' });
    expect(client.post.mock.calls[0][1].searchTerm).toBe('nurse');
    expect(out.query).toBe('nurse');
  });
});

describe('Spec 10065 — remote_only reaches the API', () => {
  it.each([
    ['camel', { isRemote: true }, 'is_remote'],
    ['snake', { is_remote: true }, 'isRemote'],
    ['both', { isRemote: true, is_remote: true }, undefined],
  ] as const)('sends the remote key in the %s style', (style, keys, absent) => {
    const body = buildSearchRequestBody({ query: 'x', remoteOnly: true }, style);
    expect(body).toMatchObject(keys);
    if (absent) expect(body).not.toHaveProperty(absent);
  });

  it('sends no remote key without remoteOnly', () => {
    const body = buildSearchRequestBody({ query: 'x' }, 'both');
    expect(body).not.toHaveProperty('isRemote');
    expect(body).not.toHaveProperty('is_remote');
  });
});

describe('Spec 10065 — per-source reasons', () => {
  it('asks the API for diagnostics', async () => {
    const client = mockClient({ jobs: [] });
    await searchJobs({ query: 'x' });
    expect(client.post.mock.calls[0][0]).toBe('/api/jobs/search?diagnostics=true');
  });

  it('returns the summary counts and the problem rows', async () => {
    mockClient({
      jobs: [],
      per_source_summary: { total: 2, actionable: 1, returned: 1, truncated: 0, by_reason: { ok: 1, not_registered: 1 } },
      per_source: [{ site: 'reed', count: 0, reason: 'not_registered', detail: 'out of market' }],
    });
    const out = await searchJobs({ query: 'x' });
    expect(out.sources).toEqual({
      by_reason: { ok: 1, not_registered: 1 },
      problems: [{ source: 'reed', reason: 'not_registered', detail: 'out of market' }],
    });
  });

  it('caps the rows at 20 and each detail at 200 characters, and leaves out a missing detail', async () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({ site: `s${i}`, count: 0, reason: 'timeout', detail: 'd'.repeat(300) }));
    rows[0] = { site: 's0', count: 0, reason: 'blocked' } as any;
    mockClient({ jobs: [], per_source_summary: { total: 25, by_reason: { timeout: 24, blocked: 1 } }, per_source: rows });
    const out = await searchJobs({ query: 'x' });
    expect(out.sources!.problems).toHaveLength(20);
    expect(out.sources!.problems[0]).toEqual({ source: 's0', reason: 'blocked' });
    expect(out.sources!.problems[1].detail).toHaveLength(200);
  });

  it('leaves sources out on a cache hit, whose summary counts no source', async () => {
    mockClient({ jobs: [], per_source_summary: { total: 0, actionable: 0, returned: 0, truncated: 0, by_reason: {} }, per_source: [] });
    const out = await searchJobs({ query: 'x' });
    expect(out).not.toHaveProperty('sources');
  });

  it('leaves sources out when the API sent no summary', async () => {
    mockClient({ jobs: [] });
    const out = await searchJobs({ query: 'x' });
    expect(out).not.toHaveProperty('sources');
  });
});
