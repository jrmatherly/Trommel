import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { JobPostDto, ScraperInputDto } from '@ever-jobs/models';
import { diceDetailRuntime, enrichDiceJobs, resetDiceDetailCache, type DiceDetailTarget } from '../src/dice.detail';

// Spec 10048: the `Dice details:` line is grepped by the deploy checks, so it must not change.
const PAGE = '<script type="application/ld+json">{"@type":"JobPosting","description":"<p>Full text</p>"}</script>';
const refused = (): Error => Object.assign(new Error('Request failed with status code 403'), { response: { status: 403 } });

const targets = (n: number): DiceDetailTarget[] =>
  Array.from({ length: n }, (_, i) => ({
    key: `k${i}`,
    job: new JobPostDto({ title: `Job ${i}`, jobUrl: `https://www.dice.com/job-detail/${i}` }),
  }));

const input = new ScraperInputDto({ searchTerm: 'x' } as never);

describe('Dice details: log line (Spec 10048)', () => {
  let log: jest.SpyInstance;

  beforeEach(() => {
    resetDiceDetailCache();
    diceDetailRuntime.now = () => 0;
    diceDetailRuntime.budgetSignal = () => new AbortController().signal;
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    delete process.env.DICE_MAX_DETAIL_FETCHES;
  });

  afterEach(() => {
    log.mockRestore();
    delete process.env.DICE_MAX_DETAIL_FETCHES;
  });

  afterAll(() => {
    diceDetailRuntime.now = () => Date.now();
    diceDetailRuntime.budgetSignal = (ms) => AbortSignal.timeout(ms);
  });

  const lines = (): string[] => log.mock.calls.map(([message]) => message).filter((m) => /details:/.test(m));

  it('logs through the plugin\'s own logger (DiceDetail)', async () => {
    const client = { get: jest.fn().mockResolvedValue({ data: PAGE }) };
    await enrichDiceJobs(client, targets(1), input);
    const contexts = log.mock.calls
      .map(([message], i) => [message, (log.mock.contexts[i] as { context?: string }).context] as const)
      .filter(([message]) => /details:/.test(String(message)))
      .map(([, context]) => context);
    expect(contexts).toEqual(['DiceDetail']);
  });

  it('all fetched, then all cached', async () => {
    const client = { get: jest.fn().mockResolvedValue({ data: PAGE }) };
    expect(await enrichDiceJobs(client, targets(2), input)).toBeUndefined();
    expect(await enrichDiceJobs(client, targets(2), input)).toBeUndefined();
    expect(lines()).toEqual([
      'Dice details: 0 cached, 2 fetched, 0 failed (window 45000 ms)',
      'Dice details: 2 cached, 0 fetched, 0 failed (window 45000 ms)',
    ]);
  });

  it('a refusal stops the phase', async () => {
    const client = { get: jest.fn().mockResolvedValueOnce({ data: PAGE }).mockRejectedValue(refused()) };
    const diagnostics = await enrichDiceJobs(client, targets(3), input);
    expect(lines()).toEqual(['Dice details: 0 cached, 2 fetched, 1 failed (window 45000 ms)']);
    expect(diagnostics?.detail).toMatch(/^1 of 2 detail fetches failed: /);
  });

  it('the budget stops the phase', async () => {
    process.env.DICE_MAX_DETAIL_FETCHES = '1';
    const client = { get: jest.fn().mockResolvedValue({ data: PAGE }) };
    expect(await enrichDiceJobs(client, targets(3), input)).toBeUndefined();
    expect(lines()).toEqual(['Dice details: 0 cached, 1 fetched, 0 failed (window 45000 ms)']);
  });
});
