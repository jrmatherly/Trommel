import { Logger } from '@nestjs/common';
import { getScrapeContext } from '@ever-jobs/common';
import { DEFAULT_CIRCUIT_POLICY, Site } from '@ever-jobs/models';
import { CircuitBreakerService } from '../circuit-breaker.service';

/**
 * Spec 10057 — only the `half-open → open (probe failure)` warn is logged inside a
 * scrape context naming its site, so the API logger's warn window (Spec 10051)
 * folds it. `closed → open`, `forceOpen` and the `MAX_SITES` error stay outside.
 */
describe('CircuitBreakerService — log context (Spec 10057)', () => {
  const SITE = Site.LINKEDIN;
  let service: CircuitBreakerService;
  let now: number;
  let seen: { level: string; message: string; site: string | undefined }[];

  beforeEach(() => {
    service = new CircuitBreakerService();
    now = 1_000_000;
    service.setClock(() => now);
    seen = [];
    for (const level of ['warn', 'error'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
        seen.push({ level, message: String(args[0]), site: getScrapeContext()?.site });
      });
    }
  });
  afterEach(() => jest.restoreAllMocks());

  const fail = async () => {
    throw new Error('boom');
  };
  const siteOf = (needle: string) => seen.filter((s) => s.message.includes(needle)).map((s) => s.site);

  async function trip(): Promise<void> {
    for (let i = 0; i < DEFAULT_CIRCUIT_POLICY.failureThreshold; i++) {
      await expect(service.exec(SITE, fail)).rejects.toThrow('boom');
    }
  }

  it('logs the half-open → open warn inside a scrape context naming the site', async () => {
    await trip();
    now += DEFAULT_CIRCUIT_POLICY.cooldownMs;
    await expect(service.exec(SITE, fail)).rejects.toThrow('boom');
    expect(siteOf('half-open → open (probe failure)')).toEqual([SITE]);
  });

  it('logs closed → open outside any scrape context', async () => {
    await trip();
    expect(siteOf('closed → open')).toEqual([undefined]);
  });

  it('logs forceOpen and the MAX_SITES error outside any scrape context', () => {
    service.forceOpen(SITE);
    service.setMaxSites(1);
    service.state(Site.INDEED);
    expect(siteOf('forceOpen')).toEqual([undefined]);
    expect(seen.filter((s) => s.level === 'error' && s.message.includes('MAX_SITES')).map((s) => s.site)).toEqual([
      undefined,
    ]);
  });
});
