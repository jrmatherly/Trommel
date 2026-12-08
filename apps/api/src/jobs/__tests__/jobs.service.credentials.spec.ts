import 'reflect-metadata';
import { IScraper, JobPostDto, JobResponseDto, ScraperInputDto, Site } from '@ever-jobs/models';
import { isNamedUnregisteredRow, type IPluginMetadata } from '@ever-jobs/plugin';
import { JobsService } from '../jobs.service';
import { failedSingleSourceReason } from '../search-completeness';

/**
 * Spec 10040 (plan 11 G1) — a keyed source with no credential at all is skipped
 * at selection: no scrape, and a `not_registered` row `missing credentials` only
 * when the request named it. Harness as `jobs.service.not-registered.spec.ts`.
 */

const JOOBLE_CREDENTIALS = [{ env: 'JOOBLE_API_KEY', auth: 'apiKey' }];
const ADZUNA_CREDENTIALS = [
  { env: 'ADZUNA_APP_ID', auth: 'appId' },
  { env: 'ADZUNA_APP_KEY', auth: 'appKey' },
];

function scraperFor(site: Site): IScraper & { scrape: jest.Mock } {
  return {
    scrape: jest.fn(
      async () =>
        new JobResponseDto([new JobPostDto({ id: `${site}-1`, title: 'Engineer', companyName: 'Co', jobUrl: `https://example.com/${site}` })]),
    ),
  };
}

function createService(plugins: Array<{ meta: IPluginMetadata; scraper: IScraper }>): JobsService {
  const service: any = Object.create(JobsService.prototype);
  service.logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
  const bySite = new Map(plugins.map((p) => [p.meta.site as Site, p]));
  service.registry = {
    size: bySite.size,
    siteForDomain: () => undefined,
    getScraper: (site: Site) => bySite.get(site)?.scraper,
    listSiteKeys: () => [...bySite.keys()],
    listAtsSites: () => [],
    listSources: (): IPluginMetadata[] => plugins.map((p) => p.meta),
  };
  service.configService = {
    get: (key: string, def?: unknown) => {
      if (key === 'retry') return { defaultRetries: 0, defaultDelayMs: 0, defaultBackoff: 'linear', perSource: {} };
      if (key === 'search.concurrency') return 4;
      if (key === 'search.deadlineMs') return 0;
      return def;
    },
  };
  service.metrics = {
    scraperDuration: { startTimer: () => () => undefined },
    scraperRequestsTotal: { inc: jest.fn() },
  };
  return service as JobsService;
}

describe('JobsService — keyed sources without credentials (Spec 10040)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  function setup() {
    delete process.env.JOOBLE_API_KEY;
    delete process.env.ADZUNA_APP_ID;
    delete process.env.ADZUNA_APP_KEY;
    const jooble = scraperFor(Site.JOOBLE);
    const adzuna = scraperFor(Site.ADZUNA);
    const linkedin = scraperFor(Site.LINKEDIN);
    const service = createService([
      { meta: { site: Site.JOOBLE, name: 'Jooble', category: 'job-board', credentials: JOOBLE_CREDENTIALS }, scraper: jooble },
      { meta: { site: Site.ADZUNA, name: 'Adzuna', category: 'job-board', credentials: ADZUNA_CREDENTIALS }, scraper: adzuna },
      { meta: { site: Site.LINKEDIN, name: 'LinkedIn', category: 'job-board' }, scraper: linkedin },
    ]);
    return { service, jooble, adzuna, linkedin };
  }

  it('skips a named source with no credential and reports it outside the problems', async () => {
    const { service, jooble } = setup();
    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.JOOBLE], searchTerm: 'engineer' }),
    );
    expect(jooble.scrape).not.toHaveBeenCalled();
    expect(out.perSource).toEqual([
      expect.objectContaining({ site: Site.JOOBLE, count: 0, reason: 'not_registered', detail: 'missing credentials' }),
    ]);
    expect(out.completeness.problemSources).toEqual([]);
    expect(out.completeness.sourcesFailed).toBe(0);
  });

  it('skips it silently in a category selection', async () => {
    const { service, jooble, linkedin } = setup();
    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteCategories: ['job-board'], searchTerm: 'engineer' }),
    );
    expect(jooble.scrape).not.toHaveBeenCalled();
    expect(linkedin.scrape).toHaveBeenCalled();
    expect(out.perSource.map((r) => r.site)).not.toContain(Site.JOOBLE);
  });

  it('runs it with the key in the environment', async () => {
    const { service, jooble } = setup();
    process.env.JOOBLE_API_KEY = 'k';
    await service.searchJobsWithDiagnostics(new ScraperInputDto({ siteType: [Site.JOOBLE], searchTerm: 'engineer' }));
    expect(jooble.scrape).toHaveBeenCalled();
  });

  it('runs it with only the request auth', async () => {
    const { service, jooble } = setup();
    await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.JOOBLE], searchTerm: 'engineer', auth: { jooble: { apiKey: 'k' } } } as any),
    );
    expect(jooble.scrape).toHaveBeenCalled();
  });

  it('runs a source with only part of its set', async () => {
    const { service, adzuna } = setup();
    process.env.ADZUNA_APP_ID = 'id';
    await service.searchJobsWithDiagnostics(new ScraperInputDto({ siteType: [Site.ADZUNA], searchTerm: 'engineer' }));
    expect(adzuna.scrape).toHaveBeenCalled();
  });

  it('keeps a search naming only that source out of the cache, as a retired one', () => {
    const row = { site: Site.JOOBLE, reason: 'not_registered', detail: 'missing credentials' } as const;
    expect(isNamedUnregisteredRow(row)).toBe(true);
    expect(failedSingleSourceReason([row as any])).toBe('not_registered');
  });
});
