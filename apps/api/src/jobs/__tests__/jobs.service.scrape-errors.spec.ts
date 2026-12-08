import 'reflect-metadata';
import { ConsoleLogger, Logger } from '@nestjs/common';
import { IScraper, JobPostDto, JobResponseDto, ScrapeDiagnostics, ScraperInputDto, Site } from '@ever-jobs/models';
import type { IPluginMetadata } from '@ever-jobs/plugin';
import { JobsService } from '../jobs.service';
import { ScrapeAwareLogger } from '../../logging/scrape-aware-logger';

/**
 * Spec 10045 (plan 11 G3) — with the API's logger, a plugin's own error line
 * during a scrape prints at debug, and the fan-out's row line (Spec 10044)
 * still carries the level. Plugins log through `new Logger(...)`, as the
 * real ones do; the fan-out logs through `JobsService`'s own `Logger`.
 */

/** A plugin that catches its failure, logs it at error, and returns a diagnostic, or throws. */
function pluginScraper(name: string, outcome: { diag?: ScrapeDiagnostics; throws?: Error; jobs?: number }): IScraper {
  const logger = new Logger(name);
  return {
    scrape: async () => {
      await Promise.resolve();
      if (outcome.throws) throw outcome.throws;
      if (outcome.diag) {
        logger.error(`${name} scrape error: ${outcome.diag.detail}`);
        return new JobResponseDto([], outcome.diag);
      }
      return new JobResponseDto(
        [new JobPostDto({ id: `${name}-1`, title: 'Engineer', companyName: 'Co', jobUrl: `https://example.com/${name}` })],
      );
    },
  };
}

const SOURCES: Array<[Site, IScraper]> = [
  [Site.DICE, pluginScraper('DiceService', { jobs: 1 })],
  [Site.JOOBLE, pluginScraper('JoobleService', { diag: new ScrapeDiagnostics('rate_limited', 'crawl queue timeout: slot not granted') })],
  [Site.GLASSDOOR, pluginScraper('GlassdoorService', { diag: new ScrapeDiagnostics('blocked', 'HTTP 403') })],
  [Site.INDEED, pluginScraper('IndeedService', { diag: new ScrapeDiagnostics('fetch_error', 'HTTP 503') })],
  [Site.LINKEDIN, pluginScraper('LinkedInService', { throws: new TypeError("Cannot read properties of undefined (reading 'title')") })],
];

function createService(): JobsService {
  const service: any = Object.create(JobsService.prototype);
  service.logger = new Logger(JobsService.name);
  const bySite = new Map(SOURCES);
  const metas: IPluginMetadata[] = SOURCES.map(([site]) => ({ site, name: site, category: 'job-board' }));
  service.registry = {
    size: bySite.size,
    siteForDomain: () => undefined,
    getScraper: (site: Site) => bySite.get(site),
    listSiteKeys: () => [...bySite.keys()],
    listAtsSites: () => [],
    listSources: () => metas,
  };
  service.configService = {
    get: (key: string, def?: unknown) => {
      if (key === 'retry') return { defaultRetries: 0, defaultDelayMs: 0, defaultBackoff: 'linear', perSource: {} };
      if (key === 'search.concurrency') return 4;
      if (key === 'search.deadlineMs') return 0;
      if (key === 'logRepeatMinutes') return 0;
      return def;
    },
  };
  service.metrics = {
    scraperDuration: { startTimer: () => () => undefined },
    scraperRequestsTotal: { inc: jest.fn() },
  };
  return service;
}

/** The ERROR lines one search prints with `appLogger` installed, as `NestFactory.create` would. */
async function errorLines(appLogger: ConsoleLogger): Promise<string[]> {
  const printed: string[] = [];
  for (const stream of ['stdout', 'stderr'] as const) {
    jest.spyOn(process[stream], 'write').mockImplementation((chunk: unknown) => {
      printed.push(String(chunk));
      return true;
    });
  }
  Logger.overrideLogger(appLogger);
  try {
    await createService().searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: SOURCES.map(([site]) => site), searchTerm: 'engineer' }),
    );
  } finally {
    jest.restoreAllMocks();
    Logger.overrideLogger(new Logger());
  }
  return printed.filter((line) => /\sERROR\s/.test(line)).map((line) => line.replace(/^.*?ERROR\s+/, '').trim());
}

describe('JobsService with the API logger — plugin errors during a scrape (Spec 10045)', () => {
  it('prints only the fan-out lines at ERROR; the plugins\' own lines go to debug', async () => {
    const lines = await errorLines(new ScrapeAwareLogger({ colors: false }));
    expect(lines.sort()).toEqual(
      [
        `[JobsService] ${Site.INDEED}: fetch_error - HTTP 503`,
        `[JobsService] ${Site.LINKEDIN}: unknown - Cannot read properties of undefined (reading 'title')`,
      ].sort(),
    );
  });

  it('measures ERROR lines for one search before (ConsoleLogger) and after (spec §5)', async () => {
    const before = await errorLines(new ConsoleLogger({ colors: false }));
    const after = await errorLines(new ScrapeAwareLogger({ colors: false }));
    expect({ before: before.length, after: after.length }).toEqual({ before: 5, after: 2 });
  });
});
