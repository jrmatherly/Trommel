import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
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
import { docsGate, docsPaths } from '../docs-gate';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const request = require('supertest');

const PUBLIC_DOCS = 'EVER_JOBS_PUBLIC_DOCS';

/**
 * Wires the docs the way `main.ts` does, gate first. Scalar ships ESM that Jest cannot load,
 * so a stand-in page sits at its path.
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
    providers: [
      JobsResolver,
      { provide: JobsService, useValue: {} },
      { provide: JobsAggregator, useValue: {} },
      { provide: CacheService, useValue: {} },
      { provide: ConfigService, useValue: config },
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.use(docsPaths(config), docsGate(config));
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

  it('auth on: GET /docs, /swg, /swg-json and /swg-yaml without a key are 403 and with the key are 200', async () => {
    app = await boot(AUTH_ON);
    for (const p of PROBES) {
      expect([p.name, 'none', (await p.send(app)).status]).toEqual([p.name, 'none', 403]);
      expect([p.name, 'wrong', (await p.send(app).set('x-api-key', 'nope')).status]).toEqual([p.name, 'wrong', 403]);
      expect([p.name, 'valid', (await p.send(app).set('x-api-key', 'k')).status]).toEqual([p.name, 'valid', 200]);
    }
  });

  it('auth on with swagger.path "api/docs": /api/docs-json is 403 without a key', async () => {
    app = await boot({ ...AUTH_ON, 'swagger.path': 'api/docs', 'scalar.path': 'reference' });
    for (const path of ['/api/docs', '/api/docs-json', '/api/docs-yaml', '/reference']) {
      expect([path, (await request(app.getHttpServer()).get(path)).status]).toEqual([path, 403]);
    }
    expect((await request(app.getHttpServer()).get('/api/docs-json').set('x-api-key', 'k')).status).toBe(200);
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
