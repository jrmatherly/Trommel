import { Test } from '@nestjs/testing';
import { Injectable, Logger } from '@nestjs/common';
import { Site, IScraper, ScraperInputDto, JobResponseDto } from '@ever-jobs/models';
import { PluginModule, PluginRegistry, setRetirementsForTesting, SourcePlugin } from '@ever-jobs/plugin';

const empty = async (_input: ScraperInputDto): Promise<JobResponseDto> =>
  ({ jobs: [], totalResults: 0, returnedResults: 0 }) as unknown as JobResponseDto;

@SourcePlugin({ site: Site.HIMALAYAS, name: 'Himalayas (test)', category: 'job-board' })
@Injectable()
class FakeHimalayasService implements IScraper {
  scrape = empty;
}

@SourcePlugin({ site: Site.NODESK, name: 'NoDesk (test)', category: 'remote' })
@Injectable()
class FakeNodeskService implements IScraper {
  scrape = empty;
}

// Spec 10049 — no board is retired now, so the retirement is a fixture.
describe('PluginDiscoveryService — retired boards (Spec 10035)', () => {
  let log: jest.SpyInstance;
  beforeEach(() => {
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    setRetirementsForTesting({ [Site.HIMALAYAS]: { question: 'Q-999', removeIn: '99.0.0' } });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    setRetirementsForTesting();
  });

  it('skips a retired board with its question and removal target', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PluginModule],
      providers: [FakeHimalayasService, FakeNodeskService],
    }).compile();
    await moduleRef.init();
    const registry = moduleRef.get(PluginRegistry);
    expect(registry.has(Site.HIMALAYAS)).toBe(false);
    expect(registry.has(Site.NODESK)).toBe(true);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Skipping retired plugin: Himalayas \(test\) \(himalayas\) — retired \(Q-999\), removal target 99\.0\.0/),
      ]),
    );
  });
});
