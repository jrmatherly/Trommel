import 'reflect-metadata';
import {
  IScraper,
  JobPostDto,
  JobResponseDto,
  ScrapeDiagnostics,
  ScraperInputDto,
  Site,
} from '@ever-jobs/models';
import type { IPluginMetadata } from '@ever-jobs/plugin';
import { JobsService } from '../jobs.service';

/**
 * Spec 10050 (plan 12 J1) — a source that needs a company input is skipped on a
 * category or default selection without one, and runs (reporting `bad_input`
 * itself) when the request names it. Harness as `jobs.service.credentials.spec.ts`.
 */

function scraperFor(site: Site, response?: () => JobResponseDto): IScraper & { scrape: jest.Mock } {
  return {
    scrape: jest.fn(
      async () =>
        response?.() ??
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

describe('JobsService — sources that need a company input (Spec 10050)', () => {
  function setup() {
    const jsonld = scraperFor(Site.JSONLD, () =>
      new JobResponseDto([], new ScrapeDiagnostics('bad_input', 'companyUrl required')),
    );
    const notion = scraperFor(Site.NOTION_PAGES);
    const linkedin = scraperFor(Site.LINKEDIN);
    const service = createService([
      { meta: { site: Site.JSONLD, name: 'JSON-LD', category: 'job-board', requiresInput: ['companyUrl'] }, scraper: jsonld },
      {
        meta: { site: Site.NOTION_PAGES, name: 'Notion', category: 'company', requiresInput: ['companySlug', 'companyUrl'] },
        scraper: notion,
      },
      { meta: { site: Site.LINKEDIN, name: 'LinkedIn', category: 'job-board' }, scraper: linkedin },
    ]);
    return { service, jsonld, notion, linkedin };
  }

  it('skips both silently on a category search without either input', async () => {
    const { service, jsonld, notion, linkedin } = setup();
    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteCategories: ['job-board', 'company'], searchTerm: 'engineer' }),
    );
    expect(jsonld.scrape).not.toHaveBeenCalled();
    expect(notion.scrape).not.toHaveBeenCalled();
    expect(linkedin.scrape).toHaveBeenCalled();
    expect(out.perSource.map((r) => r.site)).toEqual([Site.LINKEDIN]);
    expect(out.completeness.problemSources).toEqual([]);
  });

  it('runs both on a category search that carries a companyUrl', async () => {
    const { service, jsonld, notion } = setup();
    await service.searchJobsWithDiagnostics(
      new ScraperInputDto({
        siteCategories: ['job-board', 'company'],
        searchTerm: 'engineer',
        companyUrl: 'https://acme.example/careers',
      }),
    );
    expect(jsonld.scrape).toHaveBeenCalled();
    expect(notion.scrape).toHaveBeenCalled();
  });

  it('runs a named source without its input and reports its bad_input', async () => {
    const { service, jsonld } = setup();
    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.JSONLD], searchTerm: 'engineer' }),
    );
    expect(jsonld.scrape).toHaveBeenCalled();
    expect(out.perSource).toEqual([
      expect.objectContaining({ site: Site.JSONLD, count: 0, reason: 'bad_input', detail: 'companyUrl required' }),
    ]);
    expect(out.completeness.problemSources).toEqual([expect.objectContaining({ site: Site.JSONLD, reason: 'bad_input' })]);
  });
});
