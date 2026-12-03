import 'reflect-metadata';
import { performance } from 'node:perf_hooks';
import { ForbiddenException, INestApplication, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GraphQLModule } from '@nestjs/graphql';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Test } from '@nestjs/testing';
import { buildSchema, parse, specifiedRules, validate } from 'graphql';
import { JobPostDto } from '@ever-jobs/models';

import { CacheService } from '../../cache/cache.service';
import { JobsAggregator } from '../../jobs/jobs.aggregator';
import { JobsResolver } from '../../jobs/jobs.resolver';
import { JobsService } from '../../jobs/jobs.service';
import { MAX_CONCURRENT_SEARCHES_ENV_VAR, resetSearchGate, runWithSearchSlot } from '../../jobs/search-gate';
import { createGlobalValidationPipe } from '../../pipes/global-validation.pipe';
import { graphqlSecurityOptions, maxSearchFieldsRule } from '../graphql-security';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const request = require('supertest');

const fields = (n: number) =>
  Array.from({ length: n }, (_, i) => `s${i}: searchJobs(input: { searchTerm: "t${i}" }) { count }`).join('\n');

async function boot(env: Record<string, string | undefined>) {
  const jobsService = { searchJobs: jest.fn(), searchJobsWithDiagnostics: jest.fn() };
  const aggregator = {
    aggregateRaw: jest.fn(async (jobs: JobPostDto[]) => ({
      jobs,
      rawCount: jobs.length,
      deduped: false,
      dedupMetrics: undefined,
    })),
  };
  const moduleRef = await Test.createTestingModule({
    imports: [
      GraphQLModule.forRoot<ApolloDriverConfig>({
        driver: ApolloDriver,
        autoSchemaFile: true,
        path: 'graphql',
        ...graphqlSecurityOptions(env),
      }),
    ],
    providers: [
      JobsResolver,
      { provide: JobsService, useValue: jobsService },
      { provide: JobsAggregator, useValue: aggregator },
      { provide: CacheService, useValue: { get: jest.fn(async () => null), set: jest.fn() } },
      { provide: ConfigService, useValue: { get: (_k: string, def?: unknown) => def } },
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.useGlobalPipes(createGlobalValidationPipe());
  await app.init();
  jobsService.searchJobsWithDiagnostics.mockImplementation(async () => ({ jobs: [], perSource: [] }));
  const send = (body: unknown) => request(app.getHttpServer()).post('/graphql').send(body);
  return { app, search: jobsService.searchJobsWithDiagnostics, send };
}

describe('graphqlSecurityOptions: searchJobs cap (SEC-7)', () => {
  let ctx: Awaited<ReturnType<typeof boot>>;
  beforeAll(async () => {
    ctx = await boot({});
  });
  afterAll(() => ctx.app.close());
  beforeEach(() => ctx.search.mockClear());

  const expectRefused = (res: { status: number; body: any }, n: number) => {
    expect(res.status).toBe(400);
    expect(res.body.data).toBeUndefined();
    expect(res.body.errors).toEqual([
      expect.objectContaining({
        message: `Too many searchJobs fields in one operation: ${n} (max 5)`,
        extensions: expect.objectContaining({ code: 'GRAPHQL_VALIDATION_FAILED' }),
      }),
    ]);
    expect(ctx.search).not.toHaveBeenCalled();
  };

  it('50 aliased searchJobs fields answer 400 and run 0 searches', async () => {
    expectRefused(await ctx.send({ query: `{ ${fields(50)} }` }), 50);
  });

  it('6 aliased fields are refused; 5 run 5 searches; 2 run 2 searches', async () => {
    expectRefused(await ctx.send({ query: `{ ${fields(6)} }` }), 6);

    const five = await ctx.send({ query: `{ ${fields(5)} }` });
    expect(five.status).toBe(200);
    expect(five.body.errors).toBeUndefined();
    expect(ctx.search).toHaveBeenCalledTimes(5);

    ctx.search.mockClear();
    const two = await ctx.send({ query: `{ ${fields(2)} }` });
    expect(two.body.errors).toBeUndefined();
    expect(Object.keys(two.body.data)).toEqual(['s0', 's1']);
    expect(ctx.search).toHaveBeenCalledTimes(2);
  });

  it('a fragment with one searchJobs spread twice runs once', async () => {
    const res = await ctx.send({
      query: `query { ...F ...F } fragment F on Query { searchJobs(input: { searchTerm: "x" }) { count } }`,
    });
    expect(res.body.errors).toBeUndefined();
    expect(ctx.search).toHaveBeenCalledTimes(1);
  });

  it('counts fields inside named and inline fragments', async () => {
    expectRefused(
      await ctx.send({
        query: `query { ...F ... on Query { ${fields(3).replace(/s(\d)/g, 'i$1')} } }
          fragment F on Query { ${fields(3)} }`,
      }),
      6,
    );
  });

  it('counts the same field repeated without an alias, though it merges to one search', async () => {
    const one = 'searchJobs(input: { searchTerm: "x" }) { count }';
    const five = await ctx.send({ query: `{ ${Array(5).fill(one).join(' ')} }` });
    expect(five.body.errors).toBeUndefined();
    expect(ctx.search).toHaveBeenCalledTimes(1);
    ctx.search.mockClear();
    expectRefused(await ctx.send({ query: `{ ${Array(6).fill(one).join(' ')} }` }), 6);
  });

  it('counts fields under @include and @skip whatever the variables say', async () => {
    const guarded = fields(6).replace(/\) \{ count \}/g, ') @include(if: $on) { count }');
    expectRefused(await ctx.send({ query: `query($on: Boolean!) { ${guarded} }`, variables: { on: false } }), 6);
    const skipped = fields(6).replace(/\) \{ count \}/g, ') @skip(if: $off) { count }');
    expectRefused(await ctx.send({ query: `query($off: Boolean!) { ${skipped} }`, variables: { off: true } }), 6);
  });

  it('counts every operation in a document, though only the named one runs', async () => {
    const doc = `query A { ${fields(3)} } query B { ${fields(3)} }`;
    expectRefused(await ctx.send({ query: doc, operationName: 'A' }), 6);
    const ok = await ctx.send({ query: `query A { ${fields(2)} } query B { ${fields(3)} }`, operationName: 'B' });
    expect(ok.body.errors).toBeUndefined();
    expect(ctx.search).toHaveBeenCalledTimes(3);
  });

  it('refuses a batched HTTP request (an array of operations) without running it', async () => {
    const res = await ctx.send([{ query: `{ ${fields(1)} }` }, { query: `{ ${fields(1)} }` }]);
    expect(res.status).toBe(400);
    expect(res.text).toContain('Operation batching disabled');
    expect(ctx.search).not.toHaveBeenCalled();
  });

  it('a resolver that throws new Error("secret") returns an error without "secret"', async () => {
    ctx.search.mockRejectedValueOnce(new Error('secret'));
    const res = await ctx.send({ query: `{ ${fields(1)} }` });
    expect(JSON.stringify(res.body)).not.toContain('secret');
    expect(res.body.data).toBeNull();
    expect(res.body.errors).toEqual([
      { message: 'Internal error', locations: expect.any(Array), path: ['s0'], extensions: { code: 'INTERNAL_SERVER_ERROR' } },
    ]);
  });

  it.each([
    ['the busy 503', new ServiceUnavailableException('Too many searches are running. Retry in a few seconds.'), 'INTERNAL_SERVER_ERROR', 503],
    ['a 403', new ForbiddenException('nope'), 'FORBIDDEN', undefined],
  ])('keeps the message and status of %s', async (_name, err, code, status) => {
    ctx.search.mockRejectedValueOnce(err);
    const res = await ctx.send({ query: `{ ${fields(1)} }` });
    const [e] = res.body.errors;
    expect(e.message).toBe(err.message);
    expect(e.extensions.code).toBe(code);
    expect(e.extensions.status).toBe(status);
    expect(e.extensions.stacktrace).toBeUndefined();
  });

  it('keeps a validation 400 from the pipe recognisable', async () => {
    const res = await ctx.send({ query: `{ searchJobs(input: { resultsWanted: -1 }) { count } }` });
    const [e] = res.body.errors;
    expect(e.extensions.code).toBe('BAD_REQUEST');
    expect(e.message).toBe('Bad Request Exception');
    expect(e.extensions.originalError.message.join(' ')).toContain('resultsWanted');
    expect(ctx.search).not.toHaveBeenCalled();
  });

  it('5 fields while 4 searches already run: 4 run, the 5th is refused and data is null', async () => {
    const prev = process.env[MAX_CONCURRENT_SEARCHES_ENV_VAR];
    process.env[MAX_CONCURRENT_SEARCHES_ENV_VAR] = '8';
    resetSearchGate();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const holders = Array.from({ length: 4 }, () => runWithSearchSlot(() => held));
    ctx.search.mockImplementation(() =>
      runWithSearchSlot(async () => {
        await new Promise((r) => setTimeout(r, 20));
        return { jobs: [], perSource: [] };
      }),
    );
    try {
      const res = await ctx.send({ query: `{ ${fields(5)} }` });
      expect(ctx.search).toHaveBeenCalledTimes(5);
      expect(res.status).toBe(200);
      expect(res.body.data).toBeNull();
      expect(res.body.errors).toHaveLength(1);
      expect(res.body.errors[0]).toMatchObject({
        message: 'Too many searches are running. Retry in a few seconds.',
        extensions: { code: 'INTERNAL_SERVER_ERROR', status: 503 },
      });
    } finally {
      release();
      await Promise.all(holders);
      resetSearchGate();
      ctx.search.mockImplementation(async () => ({ jobs: [], perSource: [] }));
      if (prev === undefined) delete process.env[MAX_CONCURRENT_SEARCHES_ENV_VAR];
      else process.env[MAX_CONCURRENT_SEARCHES_ENV_VAR] = prev;
    }
  });
});

describe('graphqlSecurityOptions with the cap set to 0', () => {
  it('the cap 0 lets 50 through', async () => {
    const ctx = await boot({ EVER_JOBS_GRAPHQL_MAX_SEARCHES_PER_OPERATION: '0' });
    try {
      const res = await ctx.send({ query: `{ ${fields(50)} }` });
      expect(res.body.errors).toBeUndefined();
      expect(ctx.search).toHaveBeenCalledTimes(50);
    } finally {
      await ctx.app.close();
    }
  });
});

describe('graphqlSecurityOptions env parse', () => {
  const ruleCount = (env: Record<string, string>) => graphqlSecurityOptions(env).validationRules.length;
  it('defaults to 5 for unset or invalid values; 0 adds no rule', () => {
    expect(ruleCount({})).toBe(1);
    expect(ruleCount({ EVER_JOBS_GRAPHQL_MAX_SEARCHES_PER_OPERATION: 'abc' })).toBe(1);
    expect(ruleCount({ EVER_JOBS_GRAPHQL_MAX_SEARCHES_PER_OPERATION: '0' })).toBe(0);
    expect(graphqlSecurityOptions({}).introspection).toBe(true);
  });
});

describe('maxSearchFieldsRule performance', () => {
  it('validates a 5-field query in under 1 ms on average over 1,000 runs', () => {
    const schema = buildSchema('type R { count: Int } input I { searchTerm: String } type Query { searchJobs(input: I): R }');
    const doc = parse(`{ ${fields(5)} }`);
    const rules = [...specifiedRules, maxSearchFieldsRule(5)];
    expect(validate(schema, doc, rules)).toEqual([]);
    const start = performance.now();
    for (let i = 0; i < 1000; i++) validate(schema, doc, rules);
    expect((performance.now() - start) / 1000).toBeLessThan(1);
  });
});
