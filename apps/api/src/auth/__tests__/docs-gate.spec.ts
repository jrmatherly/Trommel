import 'reflect-metadata';
import { request as httpRequest, Server } from 'http';
import { AddressInfo } from 'net';
import { Controller, Get, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GraphQLModule } from '@nestjs/graphql';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';

import { CacheService } from '../../cache/cache.service';
import { graphqlSecurityOptions } from '../../config/graphql-security';
import { JobsAggregator } from '../../jobs/jobs.aggregator';
import { JobsResolver } from '../../jobs/jobs.resolver';
import { JobsService } from '../../jobs/jobs.service';
import { docsGate } from '../docs-gate';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const request = require('supertest');

const PUBLIC_DOCS = 'EVER_JOBS_PUBLIC_DOCS';
const ALLOWED_ORIGIN = 'https://a.example';

/** The probes and a few routes whose names start like a docs path. None of them is docs. */
const NON_DOCS = ['/health', '/ping', '/ready', '/api/jobs/x', '/swgx', '/swg-jsonx', '/docsx', '/graphqlx'];

@Controller()
class NonDocsController {
  @Get(NON_DOCS.map((p) => p.slice(1)))
  ok(): string {
    return 'ok';
  }
}

/**
 * Wires the docs the way `main.ts` does: CORS, then the gate, then Swagger and Scalar.
 * Scalar ships ESM that Jest cannot load, so a stand-in page sits at its path.
 */
async function boot(values: Record<string, unknown>): Promise<INestApplication> {
  const config = { get: (key: string, def?: unknown) => values[key] ?? def } as unknown as ConfigService;
  const moduleRef = await Test.createTestingModule({
    imports: [
      GraphQLModule.forRoot<ApolloDriverConfig>({
        driver: ApolloDriver,
        autoSchemaFile: true,
        path: config.get<string>('graphql.path', 'graphql'),
        ...graphqlSecurityOptions({}),
      }),
    ],
    controllers: [NonDocsController],
    providers: [
      JobsResolver,
      { provide: JobsService, useValue: {} },
      { provide: JobsAggregator, useValue: {} },
      { provide: CacheService, useValue: {} },
      { provide: ConfigService, useValue: config },
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.enableCors({
    origin: [ALLOWED_ORIGIN],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
  });
  app.use(docsGate(config));
  const document = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('t').build());
  SwaggerModule.setup(config.get<string>('swagger.path', 'swg'), app, document);
  app.use(`/${config.get<string>('scalar.path', 'docs')}`, (_req: unknown, res: { send: (b: string) => void }) =>
    res.send('<html>scalar</html>'),
  );
  await app.init();
  return app;
}

type Probe = { name: string; send: (app: INestApplication) => any };

const get = (path: string): Probe => ({
  name: `GET ${path}`,
  send: (app) => request(app.getHttpServer()).get(path),
});
const gql = (name: string, query: string): Probe => ({
  name,
  send: (app) =>
    request(app.getHttpServer()).post('/graphql').set('content-type', 'application/json').send({ query }),
});

const PROBES: Probe[] = [
  get('/swg'),
  get('/swg/swagger-ui-bundle.js'),
  get('/swg-json'),
  get('/swg-yaml'),
  get('/docs'),
  gql('introspection __schema', '{ __schema { queryType { name } } }'),
  gql('introspection __type', '{ __type(name: "Query") { name } }'),
  {
    name: 'GraphQL landing page',
    send: (app) => request(app.getHttpServer()).get('/graphql').set('accept', 'text/html'),
  },
];

const AUTH_ON = { 'auth.enabled': true, 'auth.apiKeys': ['k'] };

describe('docs gate (Spec 10002, SEC-11)', () => {
  let app: INestApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
    delete process.env[PUBLIC_DOCS];
  });

  it('auth off: docs are public and introspection is on', async () => {
    app = await boot({});
    for (const p of PROBES) expect([p.name, (await p.send(app)).status]).toEqual([p.name, 200]);
  });

  it('auth on: the docs, introspection and the GraphQL landing page are 403 without a key or with a wrong one, and 200 with the key', async () => {
    app = await boot(AUTH_ON);
    for (const p of PROBES) {
      expect([p.name, 'none', (await p.send(app)).status]).toEqual([p.name, 'none', 403]);
      expect([p.name, 'wrong', (await p.send(app).set('x-api-key', 'nope')).status]).toEqual([p.name, 'wrong', 403]);
      expect([p.name, 'valid', (await p.send(app).set('x-api-key', 'k')).status]).toEqual([p.name, 'valid', 200]);
    }
  });

  it('auth on: the docs answer 200 to the key as Authorization: Bearer, and 400 to both headers (Spec 10005)', async () => {
    app = await boot(AUTH_ON);
    for (const p of PROBES) {
      expect([p.name, 'bearer', (await p.send(app).set('authorization', 'Bearer k')).status]).toEqual([p.name, 'bearer', 200]);
      const both = await p.send(app).set('x-api-key', 'k').set('authorization', 'Bearer k');
      expect([p.name, 'both', both.status]).toEqual([p.name, 'both', 400]);
      expect(JSON.stringify(both.body)).toContain('x-api-key');
    }
  });

  it('auth on with swagger.path "api/docs": /api/docs-json is 403 without a key', async () => {
    app = await boot({ ...AUTH_ON, 'swagger.path': 'api/docs', 'scalar.path': 'reference' });
    for (const path of ['/api/docs', '/api/docs-json', '/api/docs-yaml', '/reference']) {
      expect([path, (await request(app.getHttpServer()).get(path)).status]).toEqual([path, 403]);
    }
    expect((await request(app.getHttpServer()).get('/api/docs-json').set('x-api-key', 'k')).status).toBe(200);
  });

  // Where each is served was measured: Swagger's UI at both spellings, its documents with every
  // leading slash dropped, GraphQL with one dropped.
  it.each([
    ['/', ['/api/docs'], '/gql'],
    ['//', ['/api/docs', '//api/docs'], '//gql'],
    ['///', ['/api/docs', '///api/docs'], '///gql'],
  ])(
    'auth on with paths that start with %j: the docs and introspection are 403 without a key and 200 with it',
    async (lead, uiPaths, gqlPath) => {
      app = await boot({ ...AUTH_ON, 'swagger.path': `${lead}api/docs`, 'graphql.path': `${lead}gql` });
      const server = app.getHttpServer();
      const probes: Probe[] = [
        ...uiPaths.map(get),
        get('/api/docs-json'),
        get('/api/docs-yaml'),
        {
          name: `introspection on ${gqlPath}`,
          send: () =>
            request(server)
              .post(gqlPath)
              .set('content-type', 'application/json')
              .send({ query: '{ __schema { queryType { name } } }' }),
        },
      ];
      for (const p of probes) {
        expect([p.name, 'none', (await p.send(app)).status]).toEqual([p.name, 'none', 403]);
        expect([p.name, 'valid', (await p.send(app).set('x-api-key', 'k')).status]).toEqual([p.name, 'valid', 200]);
      }
    },
  );

  it('auth on with scalar.path "/ref": the gate covers the path main.ts mounts Scalar at', async () => {
    app = await boot({ ...AUTH_ON, 'scalar.path': '/ref' });
    expect((await request(app.getHttpServer()).get('//ref')).status).toBe(403);
    expect((await request(app.getHttpServer()).get('//ref').set('x-api-key', 'k')).status).toBe(200);
  });

  it('auth on: an introspection query is refused', async () => {
    app = await boot(AUTH_ON);
    const res = await PROBES[5]!.send(app);
    expect(res.status).toBe(403);
    expect(res.body.data).toBeUndefined();
  });

  it('auth on and EVER_JOBS_PUBLIC_DOCS=true: both answer', async () => {
    process.env[PUBLIC_DOCS] = 'true';
    app = await boot(AUTH_ON);
    for (const p of PROBES) expect([p.name, (await p.send(app)).status]).toEqual([p.name, 200]);
  });

  it('auth on with no keys: the docs answer 503, as every other route does', async () => {
    app = await boot({ 'auth.enabled': true, 'auth.apiKeys': [] });
    for (const p of PROBES) expect([p.name, (await p.send(app)).status]).toEqual([p.name, 503]);
  });
});

type Req = { method: 'GET' | 'POST' | 'OPTIONS'; path: string; headers?: Record<string, string>; body?: string };

/** Sends the path exactly as given: no client between the test and the server rewrites it. */
function send(app: INestApplication, req: Req, key?: string): Promise<number> {
  const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
  const headers = { ...req.headers, ...(key ? { 'x-api-key': key } : {}) };
  return new Promise((resolve, reject) => {
    const r = httpRequest({ host: '127.0.0.1', port, method: req.method, path: req.path, headers, agent: false }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode ?? 0));
    });
    r.on('error', reject);
    r.end(req.body);
  });
}

async function listen(values: Record<string, unknown>): Promise<INestApplication> {
  const app = await boot(values);
  await app.listen(0, '127.0.0.1');
  return app;
}

const segmentsOf = (value: string): string[] => value.split('/').filter(Boolean);

/**
 * Every spelling of a configured path a router might serve: from the value as given and from
 * its segments, with 1 to 3 leading slashes, with and without a trailing slash, inner slashes
 * single and doubled, in its own, lower and upper case. Then the spellings a router would only
 * serve if it decoded or resolved the path: a percent-encoded letter, dot segments, a trailing dot.
 */
function spellingsOf(value: string): string[] {
  const out = new Set<string>();
  const segs = segmentsOf(value);
  for (const core of [segs.join('/'), segs.join('/').toLowerCase(), segs.join('/').toUpperCase()]) {
    for (const sep of ['/', '//']) {
      for (const lead of ['/', '//', '///']) {
        for (const trail of ['', '/']) out.add(lead + core.split('/').join(sep) + trail);
      }
    }
  }
  for (const lead of ['', '/', '//', '///']) {
    for (const trail of ['', '/']) out.add(lead + value + trail);
  }
  const plain = segs.join('/').toLowerCase();
  const encoded = plain.replace(/[a-z]/, (c) => `%${c.charCodeAt(0).toString(16)}`);
  for (const odd of [encoded, encoded.toUpperCase(), `./${plain}`, `x/../${plain}`, `${plain}.`, `${plain}%2f`]) {
    out.add(`/${odd}`);
  }
  return [...out].filter((p) => p.startsWith('/'));
}

const INTROSPECTION = JSON.stringify({ query: '{ __schema { queryType { name } } }' });

type Surface = {
  key: string;
  plain: string;
  requests: (path: string) => Req[];
};

const SURFACES: Surface[] = [
  {
    key: 'swagger.path',
    plain: 'swg',
    requests: (p) =>
      [p, `${p}-json`, `${p}-yaml`, `${p}/swagger-ui-init.js`].flatMap((q) => [
        { method: 'GET' as const, path: q },
        { method: 'GET' as const, path: q.toUpperCase() },
      ]),
  },
  {
    key: 'scalar.path',
    plain: 'docs',
    requests: (p) => [{ method: 'GET', path: p }],
  },
  {
    key: 'graphql.path',
    plain: 'graphql',
    requests: (p): Req[] => [
      { method: 'POST', path: p, headers: { 'content-type': 'application/json' }, body: INTROSPECTION },
      { method: 'GET', path: p, headers: { accept: 'text/html' } },
    ],
  },
];

/** The configured spellings: the plain one-segment default, then a two-segment value bent every way. */
function configuredSpellings(plain: string): string[] {
  const two = `api/${plain}`;
  const inner = two.replace('/', '//');
  return [plain, two, `/${two}`, `//${two}`, `///${two}`, `${two}/`, inner, `//${inner}`, 'Api/' + plain.toUpperCase()];
}

describe('docs gate, generated (Spec 10002, SEC-11)', () => {
  it.each(SURFACES.map((s) => [s.key, s] as const))(
    '%s: every spelling served with auth off is 403 with auth on and no key, and 200 with the key',
    async (_key, surface) => {
      const failures: string[] = [];
      let served = 0;
      let asserted = 0;
      for (const configured of configuredSpellings(surface.plain)) {
        const reqs = spellingsOf(configured).flatMap(surface.requests);
        const off = await listen({ [surface.key]: configured });
        const servedHere: Req[] = [];
        try {
          for (const r of reqs) if ((await send(off, r)) === 200) servedHere.push(r);
        } finally {
          await off.close();
        }
        expect([configured, servedHere.length > 0]).toEqual([configured, true]);
        served += servedHere.length;
        const on = await listen({ ...AUTH_ON, [surface.key]: configured });
        try {
          for (const r of servedHere) {
            const none = await send(on, r);
            const valid = await send(on, r, 'k');
            asserted += 2;
            if (none !== 403 || valid !== 200) {
              failures.push(`${configured} ${r.method} ${r.path}: no key ${none}, valid key ${valid}`);
            }
          }
        } finally {
          await on.close();
        }
      }
      process.stdout.write(`${surface.key}: ${configuredSpellings(surface.plain).length} configured, ${served} served, ${asserted} asserted\n`);
      expect(failures).toEqual([]);
    },
    120_000,
  );

  it('auth on and no key: the probes and routes that only start like a docs path are untouched', async () => {
    const app = await listen(AUTH_ON);
    try {
      for (const path of NON_DOCS) expect([path, await send(app, { method: 'GET', path })]).toEqual([path, 200]);
    } finally {
      await app.close();
    }
  });

  it('auth on: a CORS preflight to the GraphQL path from an allowed origin succeeds', async () => {
    const app = await listen(AUTH_ON);
    try {
      const status = await send(app, {
        method: 'OPTIONS',
        path: '/graphql',
        headers: {
          origin: ALLOWED_ORIGIN,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type,x-api-key',
        },
      });
      expect(status).toBe(204);
    } finally {
      await app.close();
    }
  });

  it.each(['/', '//', '///'])('auth on with a docs path of %j: the gate refuses to start', (path) => {
    for (const key of ['swagger.path', 'scalar.path', 'graphql.path']) {
      const config = { get: (k: string, d?: unknown) => ({ ...AUTH_ON, [key]: path } as Record<string, unknown>)[k] ?? d };
      expect(() => docsGate(config as unknown as ConfigService)).toThrow(/canonical form is "\/"/);
    }
  });

  it('auth off with a docs path of "/": nothing to gate, so it starts', () => {
    const config = { get: (k: string, d?: unknown) => ({ 'swagger.path': '/' } as Record<string, unknown>)[k] ?? d };
    expect(() => docsGate(config as unknown as ConfigService)).not.toThrow();
  });
});
