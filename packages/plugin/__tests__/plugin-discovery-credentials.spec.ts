import { Test } from '@nestjs/testing';
import { Injectable, Logger } from '@nestjs/common';
import { Site, IScraper, ScraperInputDto, JobResponseDto } from '@ever-jobs/models';
import { PluginModule, PluginRegistry, SourcePlugin, hasAnyCredential } from '@ever-jobs/plugin';

const empty = async (_input: ScraperInputDto): Promise<JobResponseDto> =>
  ({ jobs: [], totalResults: 0, returnedResults: 0 }) as unknown as JobResponseDto;

@SourcePlugin({
  site: Site.JOOBLE,
  name: 'Jooble (test)',
  category: 'job-board',
  credentials: [{ env: 'JOOBLE_API_KEY', auth: 'apiKey' }],
})
@Injectable()
class FakeJoobleService implements IScraper {
  scrape = empty;
}

@SourcePlugin({ site: Site.LINKEDIN, name: 'LinkedIn (test)', category: 'job-board' })
@Injectable()
class FakeLinkedinService implements IScraper {
  scrape = empty;
}

describe('keyed sources without credentials (Spec 10040)', () => {
  const saved = process.env.JOOBLE_API_KEY;
  afterEach(() => {
    if (saved === undefined) delete process.env.JOOBLE_API_KEY;
    else process.env.JOOBLE_API_KEY = saved;
    jest.restoreAllMocks();
  });

  it('discovery registers the source and logs one startup line naming it', async () => {
    delete process.env.JOOBLE_API_KEY;
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      imports: [PluginModule],
      providers: [FakeJoobleService, FakeLinkedinService],
    }).compile();
    await moduleRef.init();
    expect(moduleRef.get(PluginRegistry).has(Site.JOOBLE)).toBe(true);
    const lines = log.mock.calls.map(([m]) => String(m)).filter((m) => m.startsWith('Sources without credentials'));
    expect(lines).toEqual(['Sources without credentials: jooble']);
  });

  it('hasAnyCredential reads the environment and the request auth, and ignores blanks', () => {
    const meta = { site: Site.JOOBLE, credentials: [{ env: 'JOOBLE_API_KEY', auth: 'apiKey' }] };
    expect(hasAnyCredential(meta, undefined, {})).toBe(false);
    expect(hasAnyCredential(meta, undefined, { JOOBLE_API_KEY: '  ' })).toBe(false);
    expect(hasAnyCredential(meta, undefined, { JOOBLE_API_KEY: 'k' })).toBe(true);
    expect(hasAnyCredential(meta, { jooble: { apiKey: 'k' } }, {})).toBe(true);
    expect(hasAnyCredential({ site: Site.LINKEDIN }, undefined, {})).toBe(true);
  });
});
