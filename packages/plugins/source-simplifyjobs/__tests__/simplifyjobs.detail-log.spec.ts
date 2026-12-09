import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { JobPostDto, ScraperInputDto } from '@ever-jobs/models';
import { simplifyDetailRuntime, enrichSimplifyJobs, resetSimplifyDetailCache, type SimplifyDetailTarget } from '../src/simplifyjobs.detail';

// Spec 10048: the `Simplify details:` line is grepped by the deploy checks, so it must not change.
const PAGE = '<script type="application/ld+json">{"@type":"JobPosting","description":"<p>Full text</p>"}</script>';
const refused = (): Error => Object.assign(new Error('Request failed with status code 403'), { response: { status: 403 } });

const targets = (n: number): SimplifyDetailTarget[] =>
  Array.from({ length: n }, (_, i) => ({
    key: `k${i}`,
    url: `https://simplify.jobs/p/${i}`,
    job: new JobPostDto({ title: `Job ${i}`, jobUrl: `https://simplify.jobs/p/${i}` }),
  }));

const input = new ScraperInputDto({ searchTerm: 'x' } as never);

describe('Simplify details: log line (Spec 10048)', () => {
  let log: jest.SpyInstance;

  beforeEach(() => {
    resetSimplifyDetailCache();
    simplifyDetailRuntime.now = () => 0;
    simplifyDetailRuntime.budgetSignal = () => new AbortController().signal;
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    delete process.env.SIMPLIFYJOBS_MAX_DETAIL_FETCHES;
  });

  afterEach(() => {
    log.mockRestore();
    delete process.env.SIMPLIFYJOBS_MAX_DETAIL_FETCHES;
  });

  afterAll(() => {
    simplifyDetailRuntime.now = () => Date.now();
    simplifyDetailRuntime.budgetSignal = (ms) => AbortSignal.timeout(ms);
  });

  const lines = (): string[] => log.mock.calls.map(([message]) => message).filter((m) => /details:/.test(m));

  it('logs through the plugin\'s own logger (SimplifyJobsDetail)', async () => {
    const client = { get: jest.fn().mockResolvedValue({ data: PAGE }) };
    await enrichSimplifyJobs(client, targets(1), input);
    const contexts = log.mock.calls
      .map(([message], i) => [message, (log.mock.contexts[i] as { context?: string }).context] as const)
      .filter(([message]) => /details:/.test(String(message)))
      .map(([, context]) => context);
    expect(contexts).toEqual(['SimplifyJobsDetail']);
  });

  it('all fetched, then all cached', async () => {
    const client = { get: jest.fn().mockResolvedValue({ data: PAGE }) };
    expect(await enrichSimplifyJobs(client, targets(2), input)).toBeUndefined();
    expect(await enrichSimplifyJobs(client, targets(2), input)).toBeUndefined();
    expect(lines()).toEqual([
      'Simplify details: 0 cached, 2 fetched, 0 failed (window 45000 ms)',
      'Simplify details: 2 cached, 0 fetched, 0 failed (window 45000 ms)',
    ]);
  });

  it('a refusal stops the phase', async () => {
    const client = { get: jest.fn().mockResolvedValueOnce({ data: PAGE }).mockRejectedValue(refused()) };
    const diagnostics = await enrichSimplifyJobs(client, targets(3), input);
    expect(lines()).toEqual(['Simplify details: 0 cached, 2 fetched, 1 failed (window 45000 ms)']);
    expect(diagnostics?.detail).toMatch(/^1 of 2 detail fetches failed: /);
  });

  it('the budget stops the phase', async () => {
    process.env.SIMPLIFYJOBS_MAX_DETAIL_FETCHES = '1';
    const client = { get: jest.fn().mockResolvedValue({ data: PAGE }) };
    expect(await enrichSimplifyJobs(client, targets(3), input)).toBeUndefined();
    expect(lines()).toEqual(['Simplify details: 0 cached, 1 fetched, 0 failed (window 45000 ms)']);
  });
});
