import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { JobPostDto, ScraperInputDto } from '@ever-jobs/models';
import { wellfoundDetailRuntime, enrichWellfoundJobs, resetWellfoundDetailCache, type WellfoundDetailTarget } from '../src/wellfound.detail';

// Spec 10048: the `Wellfound details:` line is grepped by the deploy checks, so it must not change.
const PAGE = '<script type="application/ld+json">{"@type":"JobPosting","description":"<p>Full text</p>"}</script>';
const refused = (): Error => Object.assign(new Error('Request failed with status code 403'), { response: { status: 403 } });

const targets = (n: number): WellfoundDetailTarget[] =>
  Array.from({ length: n }, (_, i) => ({
    key: `k${i}`,
    url: `https://wellfound.com/jobs/${i}`,
    job: new JobPostDto({ title: `Job ${i}`, jobUrl: `https://wellfound.com/jobs/${i}` }),
  }));

const input = new ScraperInputDto({ searchTerm: 'x' } as never);

describe('Wellfound details: log line (Spec 10048)', () => {
  let log: jest.SpyInstance;

  beforeEach(() => {
    resetWellfoundDetailCache();
    wellfoundDetailRuntime.now = () => 0;
    wellfoundDetailRuntime.budgetSignal = () => new AbortController().signal;
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    delete process.env.WELLFOUND_MAX_DETAIL_FETCHES;
  });

  afterEach(() => {
    log.mockRestore();
    delete process.env.WELLFOUND_MAX_DETAIL_FETCHES;
  });

  afterAll(() => {
    wellfoundDetailRuntime.now = () => Date.now();
    wellfoundDetailRuntime.budgetSignal = (ms) => AbortSignal.timeout(ms);
  });

  const lines = (): string[] => log.mock.calls.map(([message]) => message).filter((m) => /details:/.test(m));

  it('logs through the plugin\'s own logger (WellfoundDetail)', async () => {
    const client = { get: jest.fn().mockResolvedValue({ data: PAGE }) };
    await enrichWellfoundJobs(client, targets(1), input);
    const contexts = log.mock.calls
      .map(([message], i) => [message, (log.mock.contexts[i] as { context?: string }).context] as const)
      .filter(([message]) => /details:/.test(String(message)))
      .map(([, context]) => context);
    expect(contexts).toEqual(['WellfoundDetail']);
  });

  it('all fetched, then all cached', async () => {
    const client = { get: jest.fn().mockResolvedValue({ data: PAGE }) };
    expect(await enrichWellfoundJobs(client, targets(2), input)).toBeUndefined();
    expect(await enrichWellfoundJobs(client, targets(2), input)).toBeUndefined();
    expect(lines()).toEqual([
      'Wellfound details: 0 cached, 2 fetched, 0 failed (window 45000 ms)',
      'Wellfound details: 2 cached, 0 fetched, 0 failed (window 45000 ms)',
    ]);
  });

  it('a refusal stops the phase', async () => {
    const client = { get: jest.fn().mockResolvedValueOnce({ data: PAGE }).mockRejectedValue(refused()) };
    const diagnostics = await enrichWellfoundJobs(client, targets(3), input);
    expect(lines()).toEqual(['Wellfound details: 0 cached, 2 fetched, 1 failed (window 45000 ms)']);
    expect(diagnostics?.detail).toMatch(/^1 of 2 detail fetches failed: /);
  });

  it('the budget stops the phase', async () => {
    process.env.WELLFOUND_MAX_DETAIL_FETCHES = '1';
    const client = { get: jest.fn().mockResolvedValue({ data: PAGE }) };
    expect(await enrichWellfoundJobs(client, targets(3), input)).toBeUndefined();
    expect(lines()).toEqual(['Wellfound details: 0 cached, 1 fetched, 0 failed (window 45000 ms)']);
  });
});
