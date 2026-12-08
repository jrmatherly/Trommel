import 'reflect-metadata';
import { Country, IScraper, JobPostDto, JobResponseDto, ScraperInputDto, Site } from '@ever-jobs/models';
import type { IPluginMetadata, PluginCategory } from '@ever-jobs/plugin';
import { JobsService } from '../jobs.service';

/**
 * Spec 10032 — `EVER_JOBS_MARKETS` in the search selection. Harness as
 * `jobs.service.not-registered.spec.ts`: a stub registry with only the boards
 * discovery registered. A `countries` board outside the markets was never
 * registered; a request-country board is checked per request.
 */

interface FakePlugin {
  site: Site;
  category: PluginCategory;
  scraper: IScraper & { scrape: jest.Mock };
}

function live(site: Site, count = 2): FakePlugin {
  const scraper = {
    scrape: jest.fn(async () =>
      new JobResponseDto(
        Array.from({ length: count }, (_, i) =>
          new JobPostDto({ id: `${site}-${i}`, title: `Engineer ${i}`, companyName: `Co ${site}`, jobUrl: `https://example.com/${site}/${i}` }),
        ),
      ),
    ),
  };
  return { site, category: 'job-board', scraper };
}

function createService(plugins: FakePlugin[], markets: string[] | null): JobsService {
  const service: any = Object.create(JobsService.prototype);
  service.logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
  const bySite = new Map(plugins.map((p) => [p.site, p]));
  service.registry = {
    size: bySite.size,
    siteForDomain: () => undefined,
    getScraper: (site: Site) => bySite.get(site)?.scraper,
    listSiteKeys: () => [...bySite.keys()],
    listAtsSites: () => [],
    listSources: (): IPluginMetadata[] => plugins.map((p) => ({ site: p.site, name: String(p.site), category: p.category })),
  };
  service.configService = {
    get: (key: string, def?: unknown) => {
      if (key === 'retry') return { defaultRetries: 0, defaultDelayMs: 0, defaultBackoff: 'linear', perSource: {} };
      if (key === 'search.concurrency') return 4;
      if (key === 'search.deadlineMs') return 0;
      if (key === 'markets') return markets;
      return def;
    },
  };
  service.metrics = { scraperDuration: { startTimer: () => () => undefined }, scraperRequestsTotal: { inc: jest.fn() } };
  return service as JobsService;
}

const OUTSIDE = 'outside EVER_JOBS_MARKETS';

describe('JobsService — EVER_JOBS_MARKETS (Spec 10032)', () => {
  const saved = process.env.EVER_JOBS_MARKETS;
  beforeEach(() => {
    process.env.EVER_JOBS_MARKETS = 'US';
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.EVER_JOBS_MARKETS;
    else process.env.EVER_JOBS_MARKETS = saved;
  });

  it('gives a named board that discovery left out one row and no jobs, outside the problems', async () => {
    const service = createService([live(Site.LINKEDIN)], ['US']);

    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.ARBEITSAGENTUR], searchTerm: 'engineer' }),
    );

    expect(out.jobs).toEqual([]);
    expect(out.perSource).toEqual([
      expect.objectContaining({ site: Site.ARBEITSAGENTUR, count: 0, reason: 'not_registered', detail: OUTSIDE }),
    ]);
    expect(out.completeness.problemSourcesTotal).toBe(0);
    expect(out.completeness.sourcesFailed).toBe(0);
  });

  it('leaves out a named request-country board that would search outside the markets, with the row', async () => {
    const indeed = live(Site.INDEED);
    const linkedin = live(Site.LINKEDIN, 3);
    const service = createService([indeed, linkedin], ['US']);

    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.INDEED, Site.LINKEDIN], searchTerm: 'engineer', country: Country.UK }),
    );

    expect(indeed.scraper.scrape).not.toHaveBeenCalled();
    expect(out.jobs).toHaveLength(3);
    expect(out.perSource).toContainEqual(
      expect.objectContaining({ site: Site.INDEED, count: 0, reason: 'not_registered', detail: OUTSIDE }),
    );
    expect(out.completeness.problemSourcesTotal).toBe(0);
  });

  it('leaves it out silently on a category search', async () => {
    const indeed = live(Site.INDEED);
    const linkedin = live(Site.LINKEDIN, 3);
    const service = createService([indeed, linkedin], ['US']);

    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteCategories: ['job-board'], searchTerm: 'engineer', country: Country.UK } as never),
    );

    expect(indeed.scraper.scrape).not.toHaveBeenCalled();
    expect(out.perSource.map((r) => r.site)).toEqual([Site.LINKEDIN]);
  });

  it('runs it when it searches inside the markets', async () => {
    const indeed = live(Site.INDEED);
    const service = createService([indeed], ['US']);

    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.INDEED], searchTerm: 'engineer', country: Country.USA }),
    );

    expect(indeed.scraper.scrape).toHaveBeenCalledTimes(1);
    expect(out.jobs).toHaveLength(2);
  });

  it('runs it whatever the country when no markets are set', async () => {
    delete process.env.EVER_JOBS_MARKETS;
    const indeed = live(Site.INDEED);
    const service = createService([indeed], null);

    await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.INDEED], searchTerm: 'engineer', country: Country.UK }),
    );

    expect(indeed.scraper.scrape).toHaveBeenCalledTimes(1);
  });
});
