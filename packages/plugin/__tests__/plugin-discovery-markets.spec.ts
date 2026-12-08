import { Test } from '@nestjs/testing';
import { Injectable, Logger } from '@nestjs/common';
import { Site, IScraper, ScraperInputDto, JobResponseDto } from '@ever-jobs/models';
import { MARKETS_ENV_VAR, PluginModule, PluginRegistry, SourcePlugin } from '@ever-jobs/plugin';

const empty = async (_input: ScraperInputDto): Promise<JobResponseDto> =>
  ({ jobs: [], totalResults: 0, returnedResults: 0 }) as unknown as JobResponseDto;

@SourcePlugin({ site: Site.ARBEITSAGENTUR, name: 'Arbeitsagentur (test)', category: 'government' })
@Injectable()
class FakeArbeitsagenturService implements IScraper {
  scrape = empty;
}

@SourcePlugin({ site: Site.LINKEDIN, name: 'LinkedIn (test)', category: 'job-board' })
@Injectable()
class FakeLinkedinService implements IScraper {
  scrape = empty;
}

@SourcePlugin({ site: Site.INDEED, name: 'Indeed (test)', category: 'job-board' })
@Injectable()
class FakeIndeedService implements IScraper {
  scrape = empty;
}

async function bootstrap(markets: string | undefined): Promise<PluginRegistry> {
  const original = process.env[MARKETS_ENV_VAR];
  if (markets === undefined) delete process.env[MARKETS_ENV_VAR];
  else process.env[MARKETS_ENV_VAR] = markets;
  try {
    const moduleRef = await Test.createTestingModule({
      imports: [PluginModule],
      providers: [FakeArbeitsagenturService, FakeLinkedinService, FakeIndeedService],
    }).compile();
    await moduleRef.init();
    return moduleRef.get(PluginRegistry);
  } finally {
    if (original === undefined) delete process.env[MARKETS_ENV_VAR];
    else process.env[MARKETS_ENV_VAR] = original;
  }
}

describe('PluginDiscoveryService — EVER_JOBS_MARKETS (Spec 10032)', () => {
  it('registers every board when the markets are unset', async () => {
    const registry = await bootstrap(undefined);
    expect(registry.has(Site.ARBEITSAGENTUR)).toBe(true);
    expect(registry.has(Site.LINKEDIN)).toBe(true);
  });

  it('skips a board whose countries miss the markets, and keeps global and request-country boards', async () => {
    const registry = await bootstrap('US');
    expect(registry.has(Site.ARBEITSAGENTUR)).toBe(false);
    expect(registry.has(Site.LINKEDIN)).toBe(true);
    expect(registry.has(Site.INDEED)).toBe(true);
  });

  it('registers the board under its own market', async () => {
    const registry = await bootstrap('de');
    expect(registry.has(Site.ARBEITSAGENTUR)).toBe(true);
  });

  it('logs the boards left unregistered and the boards checked per request (Spec 10037)', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    try {
      await bootstrap('US');
      const lines = log.mock.calls.map(([message]) => String(message)).filter((m) => m.startsWith('Markets:'));
      expect(lines).toEqual(['Markets: US (1 boards not registered, 1 checked per request)']);
    } finally {
      log.mockRestore();
    }
  });
});
