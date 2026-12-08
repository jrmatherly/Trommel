import { Test } from '@nestjs/testing';
import { Injectable, Logger } from '@nestjs/common';
import { Site, IScraper, ScraperInputDto, JobResponseDto } from '@ever-jobs/models';
import { PluginModule, PluginRegistry, SourcePlugin } from '@ever-jobs/plugin';

const empty = async (_input: ScraperInputDto): Promise<JobResponseDto> =>
  ({ jobs: [], totalResults: 0, returnedResults: 0 }) as unknown as JobResponseDto;

@SourcePlugin({ site: Site.DRUPALJOBS, name: 'Drupal Jobs (test)', category: 'niche' })
@Injectable()
class FakeDrupaljobsService implements IScraper {
  scrape = empty;
}

@SourcePlugin({ site: Site.NODESK, name: 'NoDesk (test)', category: 'remote' })
@Injectable()
class FakeNodeskService implements IScraper {
  scrape = empty;
}

describe('PluginDiscoveryService — boards retired by Spec 10035', () => {
  let log: jest.SpyInstance;
  beforeEach(() => {
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('skips a closed board with its own reason and removal target, and keeps a live one', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PluginModule],
      providers: [FakeDrupaljobsService, FakeNodeskService],
    }).compile();
    await moduleRef.init();
    const registry = moduleRef.get(PluginRegistry);

    expect(registry.has(Site.DRUPALJOBS)).toBe(false);
    expect(registry.has(Site.NODESK)).toBe(true);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Skipping retired plugin: Drupal Jobs \(test\) \(drupaljobs\) — retired \(Q-162\), removal target 0\.10\.0/),
      ]),
    );
  });
});
