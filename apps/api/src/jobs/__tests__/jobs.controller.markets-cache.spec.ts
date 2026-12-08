import 'reflect-metadata';
import { createCache } from 'cache-manager';
import Keyv from 'keyv';
import { CacheableMemory } from 'cacheable';
import { JobPostDto, ScraperInputDto } from '@ever-jobs/models';
import { CacheService } from '../../cache/cache.service';
import { JobsController } from '../jobs.controller';
import { COMPLETE_SEARCH } from '../search-completeness';

/**
 * Spec 10032 §2.4 — the search cache key includes `EVER_JOBS_MARKETS`, so a
 * changed setting never serves results gathered under other markets.
 */
function controllerWith(cacheManager: ReturnType<typeof createCache>, markets: string[] | null) {
  const config = {
    get: (key: string, fallback?: unknown) => {
      if (key === 'cache.enabled') return true;
      if (key === 'cache.expirySec') return 3600;
      if (key === 'markets') return markets;
      return fallback;
    },
  };
  const metrics = { cacheHitsTotal: { inc: jest.fn() }, cacheMissesTotal: { inc: jest.fn() }, cacheTimeoutsTotal: { inc: jest.fn() } };
  const cacheService = new CacheService(config as any, metrics as any, cacheManager as any);
  const jobs = [new JobPostDto({ id: 'j', title: 'Engineer', companyName: 'Acme', jobUrl: 'https://example.com/j', site: 'linkedin' })];
  const jobsService = {
    assertSearchable: jest.fn(),
    searchJobsWithDiagnostics: jest.fn(async () => ({ jobs, perSource: [], completeness: { ...COMPLETE_SEARCH } })),
  };
  const aggregator = {
    aggregateRaw: jest.fn(async (raw: JobPostDto[]) => ({ jobs: raw, rawCount: raw.length, outputCount: raw.length, deduped: false })),
  };
  const controller = new JobsController(jobsService as any, aggregator as any, {} as any, cacheService, config as any);
  jest.spyOn((controller as any).logger, 'log').mockImplementation(() => undefined);
  return { controller, jobsService };
}

const search = (controller: JobsController) =>
  controller.searchJobs(new ScraperInputDto({ siteType: ['linkedin' as any], resultsWanted: 1 })) as Promise<{ cached: boolean }>;

describe('JobsController — the cache key includes EVER_JOBS_MARKETS (Spec 10032)', () => {
  it('does not answer a search under US from an entry gathered with no markets', async () => {
    const store = createCache({ stores: [new Keyv({ store: new CacheableMemory({ ttl: 3_600_000, lruSize: 10 }) })] as any });
    await search(controllerWith(store, null).controller);

    const underUs = controllerWith(store, ['US']);
    const out = await search(underUs.controller);

    expect(out.cached).toBe(false);
    expect(underUs.jobsService.searchJobsWithDiagnostics).toHaveBeenCalledTimes(1);
  });

  it('answers the same search under the same markets from the cache', async () => {
    const store = createCache({ stores: [new Keyv({ store: new CacheableMemory({ ttl: 3_600_000, lruSize: 10 }) })] as any });
    await search(controllerWith(store, ['US']).controller);

    const again = controllerWith(store, ['US']);
    expect((await search(again.controller)).cached).toBe(true);
  });
});
