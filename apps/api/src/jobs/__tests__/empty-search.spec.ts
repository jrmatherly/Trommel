import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import {
  DEFAULT_SEARCH_CATEGORIES,
  JobResponseDto,
  ScraperInputDto,
  Site,
} from '@ever-jobs/models';
import type { IPluginMetadata, PluginCategory } from '@ever-jobs/plugin';
import { createGlobalValidationPipe } from '../../pipes/global-validation.pipe';
import { JobsService } from '../jobs.service';

/**
 * Spec 10014 — a search that names no source is a 400 on every route, before
 * any scraper runs, unless `EVER_JOBS_EMPTY_SEARCH=allow`.
 */

interface FakePlugin {
  site: Site;
  category: PluginCategory;
  isAts?: boolean;
  scrape: jest.Mock;
}

const plugin = (site: Site, category: PluginCategory, isAts = false): FakePlugin => ({
  site,
  category,
  isAts,
  scrape: jest.fn(async () => new JobResponseDto([])),
});

function createService(emptySelection?: 'allow' | 'refuse') {
  const plugins = [
    plugin(Site.LINKEDIN, 'job-board'),
    plugin(Site.REMOTEOK, 'remote'),
    plugin(Site.GREENHOUSE, 'ats', true),
  ];
  const service: any = Object.create(JobsService.prototype);
  service.logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
  const bySite = new Map(plugins.map((p) => [p.site, p]));
  service.registry = {
    size: bySite.size,
    siteForDomain: () => undefined,
    getScraper: (site: Site) => bySite.get(site),
    listSiteKeys: () => [...bySite.keys()],
    listAtsSites: () => plugins.filter((p) => p.isAts).map((p) => p.site),
    listSources: (): IPluginMetadata[] =>
      plugins.map((p) => ({ site: p.site, name: String(p.site), category: p.category, isAts: p.isAts })),
  };
  service.configService = {
    get: (key: string, def?: unknown) => {
      if (key === 'retry') {
        return { defaultRetries: 0, defaultDelayMs: 0, defaultBackoff: 'linear', perSource: {} };
      }
      if (key === 'search.concurrency') return 4;
      if (key === 'search.deadlineMs') return 0;
      if (key === 'search.emptySelection' && emptySelection) return emptySelection;
      return def;
    },
  };
  service.metrics = {
    scraperDuration: { startTimer: () => () => undefined },
    scraperRequestsTotal: { inc: jest.fn() },
  };
  return { service: service as JobsService, plugins };
}

const SELECTORS = ['siteType', 'companyDomain', 'companyUrl', 'companySlug', 'siteCategories'];

async function refusal(run: () => unknown): Promise<BadRequestException> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return error as BadRequestException;
  }
  throw new Error('expected a BadRequestException');
}

describe('JobsService — a search must name its sources (Spec 10014)', () => {
  it.each([
    ['{}', {}],
    ['siteCategories: []', { siteCategories: [] }],
    ['siteType: []', { siteType: [] }],
    ['a keyword only', { searchTerm: 'engineer' }],
    ['a companyUrl that is not an ATS board', { companyUrl: 'https://example.com/careers' }],
    ['a blank companySlug', { companySlug: '   ' }],
  ])('%s is a 400 naming the selectors, from both entry points, and no scraper runs', async (_l, body) => {
    const { service, plugins } = createService();
    for (const run of [
      () => service.assertSearchable(new ScraperInputDto(body as Partial<ScraperInputDto>)),
      () => service.searchJobsWithDiagnostics(new ScraperInputDto(body as Partial<ScraperInputDto>)),
    ]) {
      const error = await refusal(run);
      for (const selector of SELECTORS) expect(error.message).toContain(selector);
    }
    for (const p of plugins) expect(p.scrape).not.toHaveBeenCalled();
  });

  it('an unknown key is dropped by the global validation pipe and then refused', async () => {
    const { service } = createService();
    const input = (await createGlobalValidationPipe().transform(
      { foo: 1 },
      { type: 'body', metatype: ScraperInputDto },
    )) as ScraperInputDto;
    await refusal(() => service.searchJobsWithDiagnostics(input));
  });

  it.each([
    ['the default categories', { siteCategories: [...DEFAULT_SEARCH_CATEGORIES] }, [Site.LINKEDIN, Site.REMOTEOK]],
    ['a siteType', { siteType: [Site.LINKEDIN] }, [Site.LINKEDIN]],
    ['a bare companySlug', { companySlug: 'acme' }, [Site.GREENHOUSE]],
    ['an ATS companyUrl', { companyUrl: 'https://boards.greenhouse.io/acme' }, [Site.GREENHOUSE]],
    ['siteCategories [ats] with no slug', { siteCategories: ['ats'] }, []],
  ])('%s selects sources and is searched', async (_l, body, called) => {
    const { service, plugins } = createService();
    const input = () => new ScraperInputDto(body as Partial<ScraperInputDto>);
    expect(() => service.assertSearchable(input())).not.toThrow();
    await service.searchJobsWithDiagnostics(input());
    expect(plugins.filter((p) => p.scrape.mock.calls.length > 0).map((p) => p.site)).toEqual(called);
  });

  it('EVER_JOBS_EMPTY_SEARCH=allow keeps the old default fan-out', async () => {
    const { service, plugins } = createService('allow');
    expect(() => service.assertSearchable(new ScraperInputDto({}))).not.toThrow();
    await service.searchJobsWithDiagnostics(new ScraperInputDto({}));
    expect(plugins.filter((p) => p.scrape.mock.calls.length > 0).map((p) => p.site)).toEqual([
      Site.LINKEDIN,
      Site.REMOTEOK,
    ]);
  });
});

// The routes call `assertSearchable` before reading the search cache, so a
// cached entry for a no-source search (written before Spec 10014, or under
// `allow`) never answers one with a 200.
describe('Routes refuse a search that names no source before the cache (Spec 10014)', () => {
  const { JobsController } = jest.requireActual('../jobs.controller');
  const { JobsResolver } = jest.requireActual('../jobs.resolver');

  function deps() {
    const { service } = createService();
    const jobsService = {
      assertSearchable: (input: ScraperInputDto) => service.assertSearchable(input),
      searchJobsWithDiagnostics: jest.fn(),
    };
    const cacheService = { get: jest.fn(async () => [] as unknown[]), set: jest.fn() };
    const aggregator = { aggregateRaw: jest.fn() };
    const config = { get: (_k: string, def?: unknown) => def };
    return { jobsService, cacheService, aggregator, config };
  }

  it.each(['json', 'csv', 'ndjson'])('POST /api/jobs/search format=%s', async (format) => {
    const d = deps();
    const controller = new JobsController(d.jobsService, d.aggregator, {}, d.cacheService, d.config);
    await expect(controller.searchJobs(new ScraperInputDto({}), format)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(d.cacheService.get).not.toHaveBeenCalled();
    expect(d.jobsService.searchJobsWithDiagnostics).not.toHaveBeenCalled();
  });

  it('POST /api/jobs/analyze', async () => {
    const d = deps();
    const controller = new JobsController(d.jobsService, d.aggregator, {}, d.cacheService, d.config);
    await expect(controller.analyzeJobs(new ScraperInputDto({}))).rejects.toBeInstanceOf(BadRequestException);
    expect(d.jobsService.searchJobsWithDiagnostics).not.toHaveBeenCalled();
  });

  it('GraphQL searchJobs', async () => {
    const d = deps();
    const resolver = new JobsResolver(d.jobsService, d.aggregator, d.cacheService, d.config);
    await expect(resolver.searchJobs({ searchTerm: 'engineer' })).rejects.toBeInstanceOf(BadRequestException);
    expect(d.cacheService.get).not.toHaveBeenCalled();
  });
});
