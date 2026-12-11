import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { JobPostDto, SourceDiagnosticDto } from '@ever-jobs/models';
import { JobsResolver } from '../jobs.resolver';
import { LocatedSourceDiagnosticDto } from '../jobs.service';
import { SearchJobsInput } from '../gql-types';

/** Spec 1720 / FR-13 — the GraphQL search honours EVER_JOBS_CACHE_MAX_JOBS like REST. */
describe('JobsResolver — cache bound (Spec 1720 / FR-13)', () => {
  function run(
    jobCount: number,
    config: Record<string, unknown>,
    completeness?: { complete: boolean; stopReason: string | null },
    perSource: SourceDiagnosticDto[] = [],
  ) {
    const jobs = Array.from(
      { length: jobCount },
      (_, i) => new JobPostDto({ id: `j${i}`, title: `Role ${i}`, jobUrl: `https://e.test/${i}` }),
    );
    const cacheService = { get: jest.fn().mockResolvedValue(null), set: jest.fn().mockResolvedValue(undefined) };
    const resolver = new JobsResolver(
      { assertSearchable: () => undefined, searchJobsWithDiagnostics: jest.fn().mockResolvedValue({ jobs, perSource, completeness }) } as any,
      {
        aggregateRaw: jest.fn(async (raw: JobPostDto[]) => ({
          jobs: raw,
          rawCount: raw.length,
          outputCount: raw.length,
          deduped: false,
        })),
      } as any,
      cacheService as any,
      { get: (k: string, def?: unknown) => (k in config ? config[k] : def) } as any,
    );
    const input = new SearchJobsInput();
    input.searchTerm = 'node';
    return { cacheService, done: resolver.searchJobs(input) };
  }

  it('caches a set at the limit', async () => {
    const { cacheService, done } = run(2, { 'cache.maxJobs': 2 });
    await done;
    expect(cacheService.set).toHaveBeenCalledTimes(1);
  });

  it('serves but does not cache a set above the limit', async () => {
    const { cacheService, done } = run(3, { 'cache.maxJobs': 2 });
    expect((await done).count).toBe(3);
    expect(cacheService.set).not.toHaveBeenCalled();
  });

  it('serves but does not cache an incomplete crawl (Spec 1721 / FR-20)', async () => {
    const { cacheService, done } = run(2, { 'cache.maxJobs': 5000 }, { complete: false, stopReason: 'deadline' });
    expect((await done).count).toBe(2);
    expect(cacheService.set).not.toHaveBeenCalled();
  });

  it('caches a complete crawl', async () => {
    const { cacheService, done } = run(2, { 'cache.maxJobs': 5000 }, { complete: true, stopReason: null });
    await done;
    expect(cacheService.set).toHaveBeenCalledTimes(1);
  });

  it('0 never caches', async () => {
    const { cacheService, done } = run(1, { 'cache.maxJobs': 0 });
    await done;
    expect(cacheService.set).not.toHaveBeenCalled();
  });

  /**
   * T-2982 — like REST (Spec 5164), a failed single-source result is served but
   * not cached: cached, every repeat would get `[]` for the full TTL, even after
   * the source recovers.
   */
  describe('failed single-source result (T-2982)', () => {
    const complete = { complete: true, stopReason: null };

    afterEach(() => jest.restoreAllMocks());

    it('a blocked single source with no jobs is not cached', async () => {
      const log = jest.spyOn(Logger.prototype, 'log');
      const { cacheService, done } = run(0, { 'cache.maxJobs': 5000 }, complete, [
        new SourceDiagnosticDto('linkedin', 0, 'blocked', 'HTTP 403'),
      ]);
      const result = await done;
      expect(result.count).toBe(0);
      expect(result.cached).toBe(false);
      expect(cacheService.set).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith('Not caching a failed single-source result (blocked)');
    });

    it('a partial single source is served but not cached', async () => {
      const { cacheService, done } = run(2, { 'cache.maxJobs': 5000 }, complete, [
        new SourceDiagnosticDto('linkedin', 2, 'partial', '2 postings then 403'),
      ]);
      expect((await done).count).toBe(2);
      expect(cacheService.set).not.toHaveBeenCalled();
    });

    it('one source searched in two locations, both timed out, is not cached', async () => {
      const { cacheService, done } = run(0, { 'cache.maxJobs': 5000 }, complete, [
        new LocatedSourceDiagnosticDto('linkedin', 0, 'timeout', 'deadline exceeded', 'Berlin'),
        new LocatedSourceDiagnosticDto('linkedin', 0, 'timeout', 'deadline exceeded', 'Paris'),
      ]);
      await done;
      expect(cacheService.set).not.toHaveBeenCalled();
    });

    it('a failed single source with a location over the cap is not cached', async () => {
      const { cacheService, done } = run(0, { 'cache.maxJobs': 5000 }, complete, [
        new LocatedSourceDiagnosticDto('linkedin', 0, 'timeout', 'deadline exceeded', 'Berlin'),
        new LocatedSourceDiagnosticDto('linkedin', 0, 'timeout', 'deadline exceeded', 'Paris'),
        new SourceDiagnosticDto('location:Rome', 0, 'bad_input', 'dropped: over the 2-location cap'),
      ]);
      await done;
      expect(cacheService.set).not.toHaveBeenCalled();
    });

    it('an ok single source is still cached', async () => {
      const { cacheService, done } = run(2, { 'cache.maxJobs': 5000 }, complete, [
        new SourceDiagnosticDto('linkedin', 2, 'ok'),
      ]);
      await done;
      expect(cacheService.set).toHaveBeenCalledTimes(1);
    });

    it('an empty single source is still cached', async () => {
      const { cacheService, done } = run(0, { 'cache.maxJobs': 5000 }, complete, [
        new SourceDiagnosticDto('linkedin', 0, 'empty'),
      ]);
      await done;
      expect(cacheService.set).toHaveBeenCalledTimes(1);
    });

    it('a multi-source search with a failing source is still cached', async () => {
      const { cacheService, done } = run(1, { 'cache.maxJobs': 5000 }, complete, [
        new SourceDiagnosticDto('linkedin', 1, 'ok'),
        new SourceDiagnosticDto('ashby', 0, 'fetch_error', 'boom'),
      ]);
      await done;
      expect(cacheService.set).toHaveBeenCalledTimes(1);
    });
  });
});

/** Spec 10064 — the GraphQL cache key sees the defaults and the clamp the search runs with. */
describe('JobsResolver — cache key defaults (Spec 10064)', () => {
  function keyFor(fields: Partial<SearchJobsInput>, config: Record<string, unknown> = {}) {
    const cacheService = { get: jest.fn().mockResolvedValue(null), set: jest.fn().mockResolvedValue(undefined) };
    const resolver = new JobsResolver(
      { assertSearchable: () => undefined, searchJobsWithDiagnostics: jest.fn().mockResolvedValue({ jobs: [], perSource: [] }) } as any,
      { aggregateRaw: jest.fn(async () => ({ jobs: [], rawCount: 0, outputCount: 0, deduped: false })) } as any,
      cacheService as any,
      { get: (k: string, def?: unknown) => (k in config ? config[k] : def) } as any,
    );
    const input = Object.assign(new SearchJobsInput(), { searchTerm: 'node' }, fields);
    return resolver.searchJobs(input).then(() => cacheService.get.mock.calls[0][0]);
  }

  it('keys an omitted resultsWanted as the default 20', async () => {
    expect(await keyFor({})).toEqual(await keyFor({ resultsWanted: 20 }));
  });

  it('keys an omitted descriptionFormat as markdown', async () => {
    expect(await keyFor({})).toEqual(await keyFor({ descriptionFormat: 'markdown' as never }));
  });

  it('keys a resultsWanted above the maximum as the maximum', async () => {
    const config = { 'search.maxResultsWanted': 50 };
    expect(await keyFor({ resultsWanted: 500 }, config)).toEqual(await keyFor({ resultsWanted: 50 }, config));
  });
});
