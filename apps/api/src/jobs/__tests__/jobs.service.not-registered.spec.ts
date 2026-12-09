import 'reflect-metadata';
import { IScraper, JobPostDto, JobResponseDto, ScraperInputDto, Site } from '@ever-jobs/models';
import { setRetirementsForTesting, type IPluginMetadata, type PluginCategory } from '@ever-jobs/plugin';
import { JobsService } from '../jobs.service';

/**
 * Spec 10022 (plan 9 E2) — a request that names a site with no registered
 * scraper gets a `not_registered` row instead of nothing. The row names why
 * (retired, disabled by env, or not registered) and stays out of the
 * completeness record, which is what the NDJSON `end` line carries.
 *
 * Harness as `jobs.service.list-mode.spec.ts`: the service is built with
 * `Object.create` and a stub registry holding only the "live" plugins.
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
        Array.from(
          { length: count },
          (_, i) =>
            new JobPostDto({
              id: `${site}-${i}`,
              title: `Engineer ${i}`,
              companyName: `Co ${site}`,
              jobUrl: `https://example.com/${site}/${i}`,
            }),
        ),
      ),
    ),
  };
  return { site, category: 'job-board', scraper };
}

function createService(plugins: FakePlugin[]): JobsService {
  const service: any = Object.create(JobsService.prototype);
  service.logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
  const bySite = new Map(plugins.map((p) => [p.site, p]));
  service.registry = {
    size: bySite.size,
    siteForDomain: () => undefined,
    getScraper: (site: Site) => bySite.get(site)?.scraper,
    listSiteKeys: () => [...bySite.keys()],
    listAtsSites: () => [],
    listSources: (): IPluginMetadata[] =>
      plugins.map((p) => ({ site: p.site, name: String(p.site), category: p.category })),
  };
  service.configService = {
    get: (key: string, def?: unknown) => {
      if (key === 'retry') {
        return { defaultRetries: 0, defaultDelayMs: 0, defaultBackoff: 'linear', perSource: {} };
      }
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

const DISABLED_ENV = 'EVER_JOBS_DISABLED_SOURCES';

describe('JobsService — a named source that is not registered (Spec 10022)', () => {
  const original = process.env[DISABLED_ENV];
  // Spec 10049 — no board is retired now, so the retirements are a fixture.
  beforeEach(() =>
    setRetirementsForTesting({
      [Site.HIMALAYAS]: { question: 'Q-999', removeIn: '99.0.0' },
      [Site.REMOTEOK]: { question: 'Q-998', removeIn: '99.0.0' },
    }),
  );
  afterEach(() => {
    setRetirementsForTesting();
    if (original === undefined) delete process.env[DISABLED_ENV];
    else process.env[DISABLED_ENV] = original;
  });

  function expectOutsideCompleteness(completeness: any, site: Site): void {
    expect(completeness.problemSources.map((p: { site: string }) => p.site)).not.toContain(site);
    expect(completeness.problemSourcesTotal).toBe(0);
    expect(completeness.sourcesFailed).toBe(0);
    expect(completeness.complete).toBe(true);
    expect(completeness.stopReason).toBeNull();
  }

  it('naming only a retired source returns no jobs and one not_registered row', async () => {
    delete process.env[DISABLED_ENV];
    const service = createService([live(Site.LINKEDIN)]);

    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.HIMALAYAS], searchTerm: 'engineer' }),
    );

    expect(out.jobs).toEqual([]);
    expect(out.perSource).toEqual([
      expect.objectContaining({ site: Site.HIMALAYAS, count: 0, reason: 'not_registered', detail: 'retired (Q-999)' }),
    ]);
    expectOutsideCompleteness(out.completeness, Site.HIMALAYAS);
  });

  it('naming a retired source and a live one returns the live jobs plus the row', async () => {
    delete process.env[DISABLED_ENV];
    const linkedin = live(Site.LINKEDIN, 3);
    const service = createService([linkedin]);

    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.HIMALAYAS, Site.LINKEDIN], searchTerm: 'engineer' }),
    );

    expect(linkedin.scraper.scrape).toHaveBeenCalledTimes(1);
    expect(out.jobs).toHaveLength(3);
    expect(out.perSource).toEqual([
      expect.objectContaining({ site: Site.LINKEDIN, count: 3, reason: 'ok' }),
      expect.objectContaining({ site: Site.HIMALAYAS, count: 0, reason: 'not_registered', detail: 'retired (Q-999)' }),
    ]);
    expectOutsideCompleteness(out.completeness, Site.HIMALAYAS);
  });

  it('a site disabled by EVER_JOBS_DISABLED_SOURCES gets the row with its own detail', async () => {
    process.env[DISABLED_ENV] = 'bayt';
    const service = createService([live(Site.LINKEDIN)]);

    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.BAYT, Site.LINKEDIN], searchTerm: 'engineer' }),
    );

    expect(out.jobs).toHaveLength(2);
    expect(out.perSource).toContainEqual(
      expect.objectContaining({
        site: Site.BAYT,
        count: 0,
        reason: 'not_registered',
        detail: 'disabled by EVER_JOBS_DISABLED_SOURCES',
      }),
    );
    expectOutsideCompleteness(out.completeness, Site.BAYT);
  });

  it('a retired source named twice gets exactly one row', async () => {
    delete process.env[DISABLED_ENV];
    const service = createService([live(Site.LINKEDIN)]);

    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.HIMALAYAS, Site.HIMALAYAS], searchTerm: 'engineer' }),
    );

    expect(out.perSource).toEqual([
      expect.objectContaining({ site: Site.HIMALAYAS, reason: 'not_registered', detail: 'retired (Q-999)' }),
    ]);
  });

  it('each retired board gets its own detail (Spec 10035)', async () => {
    delete process.env[DISABLED_ENV];
    const service = createService([live(Site.LINKEDIN)]);

    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.REMOTEOK], searchTerm: 'engineer' }),
    );

    expect(out.perSource).toEqual([
      expect.objectContaining({ site: Site.REMOTEOK, reason: 'not_registered', detail: 'retired (Q-998)' }),
    ]);
    expectOutsideCompleteness(out.completeness, Site.REMOTEOK);
  });

  it('a site neither retired nor disabled reads "not registered"', async () => {
    delete process.env[DISABLED_ENV];
    const service = createService([live(Site.LINKEDIN)]);

    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.BAYT], searchTerm: 'engineer' }),
    );

    expect(out.perSource).toEqual([
      expect.objectContaining({ site: Site.BAYT, reason: 'not_registered', detail: 'not registered' }),
    ]);
    expectOutsideCompleteness(out.completeness, Site.BAYT);
  });
});
