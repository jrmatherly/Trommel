import 'reflect-metadata';
import { JobPostDto, Site } from '@ever-jobs/models';
import { DedupHybridService } from '@ever-jobs/dedup-hybrid';
import { JobsAggregator } from '../jobs.aggregator';

/**
 * Spec 10002 / SEC-1 — the engine rejects a job with no title or no company,
 * and the aggregator keeps each rejected job alone instead of dropping it.
 */

function job(id: string, overrides: Partial<JobPostDto> = {}): JobPostDto {
  return new JobPostDto({
    id,
    site: Site.LINKEDIN,
    title: 'Data Engineer',
    companyName: 'Acme Corp',
    jobUrl: `https://example.com/jobs/${id}`,
    ...overrides,
  });
}

const jobsService = { searchJobs: jest.fn() } as any;
const options = { persist: false, careerLevels: undefined };

function aggregator(): JobsAggregator {
  return new JobsAggregator(jobsService, new DedupHybridService());
}

describe('JobsAggregator — jobs the dedup engine rejects (SEC-1)', () => {
  it('returns all three jobs when two lack a company or a title', async () => {
    const raw = [
      job('ok'),
      job('no-company', { companyName: null as unknown as string }),
      job('no-title', { title: '' }),
    ];
    const result = await aggregator().aggregateRaw(raw, options);

    expect(result.jobs.map((j) => j.id).sort()).toEqual(['no-company', 'no-title', 'ok']);
    expect(result.rawCount).toBe(3);
    expect(result.outputCount).toBe(3);
    expect(result.deduped).toBe(true);
    expect(result.dedupMetrics).toMatchObject({ inputCount: 3, outputCount: 3, mergedPairs: 0 });
  });

  it('keeps input order', async () => {
    const raw = [
      job('no-company', { companyName: null as unknown as string }),
      job('ok'),
      job('no-title', { title: '' }),
    ];
    const result = await aggregator().aggregateRaw(raw, options);

    expect(result.jobs.map((j) => j.id)).toEqual(['no-company', 'ok', 'no-title']);
  });

  it('keeps two no-company jobs with the same title apart, with different dedupKeys', async () => {
    const raw = [
      job('a', { companyName: null as unknown as string }),
      job('b', { companyName: null as unknown as string }),
    ];
    const result = await aggregator().aggregateRaw(raw, options);

    expect(result.jobs.map((j) => j.id)).toEqual(['a', 'b']);
    const [a, b] = result.jobs;
    expect(a!.dedupKey).toBeDefined();
    expect(b!.dedupKey).toBeDefined();
    expect(a!.dedupKey).not.toBe(b!.dedupKey);
  });

  it('gives a rejected job the same dedupKey on a second run', async () => {
    const make = () => [
      job('a', { companyName: null as unknown as string }),
      job('b', { companyName: null as unknown as string }),
    ];
    const first = await aggregator().aggregateRaw(make(), options);
    const second = await aggregator().aggregateRaw(make(), options);

    expect(first.jobs).toHaveLength(2);
    expect(second.jobs.map((j) => j.dedupKey)).toEqual(first.jobs.map((j) => j.dedupKey));
  });

  it('drops a rejected job that an exclusion matched', async () => {
    const raw = [
      job('ok', { title: 'Software Engineer' }),
      job('no-company', { companyName: null as unknown as string }),
    ];
    const result = await aggregator().aggregateRaw(raw, {
      ...options,
      exclusions: { titleTerms: ['data'] },
    });

    expect(result.jobs.map((j) => j.id)).toEqual(['ok']);
  });

  it('still merges two valid duplicates', async () => {
    const raw = [job('dup-1'), job('dup-2'), job('no-title', { title: '' })];
    const result = await aggregator().aggregateRaw(raw, options);

    expect(result.jobs.map((j) => j.id)).toEqual(['dup-1', 'no-title']);
    expect(result.outputCount).toBe(2);
    expect(result.dedupMetrics).toMatchObject({ inputCount: 3, outputCount: 2, mergedPairs: 1 });
  });
});
