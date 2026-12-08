import { Test } from '@nestjs/testing';
import { Injectable, Logger } from '@nestjs/common';
import { Site, IScraper, ScraperInputDto, JobResponseDto } from '@ever-jobs/models';
import { PluginModule, PluginRegistry, SourcePlugin } from '@ever-jobs/plugin';

const empty = async (_input: ScraperInputDto): Promise<JobResponseDto> =>
  ({ jobs: [], totalResults: 0, returnedResults: 0 }) as unknown as JobResponseDto;

@SourcePlugin({ site: Site.MONSTER, name: 'Monster (test)', category: 'job-board' })
@Injectable()
class FakeMonsterService implements IScraper {
  scrape = empty;
}

@SourcePlugin({ site: Site.NODESK, name: 'NoDesk (test)', category: 'remote' })
@Injectable()
class FakeNodeskService implements IScraper {
  scrape = empty;
}

describe('PluginDiscoveryService — retired boards (Spec 10035; Spec 10042 deleted its four)', () => {
  let log: jest.SpyInstance;
  beforeEach(() => {
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('skips a board retired by Spec 10038 with Q-163 and removal target 0.11.0', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PluginModule],
      providers: [FakeMonsterService, FakeNodeskService],
    }).compile();
    await moduleRef.init();
    const registry = moduleRef.get(PluginRegistry);
    expect(registry.has(Site.MONSTER)).toBe(false);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Skipping retired plugin: Monster \(test\) \(monster\) — retired \(Q-163\), removal target 0\.11\.0/),
      ]),
    );
  });
});
