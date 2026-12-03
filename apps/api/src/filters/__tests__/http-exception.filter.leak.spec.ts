/**
 * SEC-5 — an unhandled error's message never reaches the caller; the server
 * log keeps it. Boots a tiny app with the real filter as `APP_FILTER` and the
 * real request-context middleware, as `main.ts` wires them.
 */
import 'reflect-metadata';
import { BadRequestException, Body, Controller, Get, INestApplication, Logger, Post } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';

import { HttpExceptionFilter } from '../http-exception.filter';
import { publicMessage } from '../public-error';
import { SearchBusyException } from '../../jobs/search-gate';
import { requestContextMiddleware } from '../../middleware/request-context.middleware';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const request = require('supertest');

const SECRET_MESSAGE = 'connect ECONNREFUSED 10.0.3.7:5432 user=jobs password=hunter2';

@Controller('api/leak')
class LeakController {
  @Get('boom')
  boom(): never {
    throw new Error(SECRET_MESSAGE);
  }

  @Get('bad')
  bad(): never {
    throw new BadRequestException('bad input');
  }

  @Get('busy')
  busy(): never {
    throw new SearchBusyException();
  }

  @Post('echo')
  echo(@Body() body: unknown) {
    return { ok: typeof body };
  }
}

describe('HttpExceptionFilter — no internal messages in responses (SEC-5)', () => {
  let app: INestApplication;
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  const logged = (spy: jest.SpyInstance) => spy.mock.calls.map((args) => args.map(String).join(' '));

  beforeEach(async () => {
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      controllers: [LeakController],
      providers: [{ provide: APP_FILTER, useClass: HttpExceptionFilter }],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.use(requestContextMiddleware);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  it('a plain Error answers 500 and the body has no "hunter2" and no "10.0.3.7"', async () => {
    const res = await request(app.getHttpServer()).get('/api/leak/boom');
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('Internal Server Error');
    expect(res.body.detail).toBe('An unexpected error occurred');
    expect(res.text).not.toContain('hunter2');
    expect(res.text).not.toContain('10.0.3.7');
  });

  it('the body carries the requestId sent in x-request-id', async () => {
    const res = await request(app.getHttpServer()).get('/api/leak/boom').set('x-request-id', 'req-abc-123');
    expect(res.body.requestId).toBe('req-abc-123');
  });

  it('the summary log line has the request id and no 10-digit "ms" number', async () => {
    await request(app.getHttpServer()).get('/api/leak/boom').set('x-request-id', 'req-sum-1');
    const summary = logged(errorSpy).filter((line) => line.startsWith('✕'));
    expect(summary).toHaveLength(1);
    expect(summary[0]).toContain('[req-sum-1]');
    expect(summary[0]).toContain('GET /api/leak/boom 500');
    expect(summary[0]).not.toMatch(/\d{10,}ms/);
    expect(summary[0]).not.toContain('no-id');
  });

  it('the full message is still logged once at error level', async () => {
    await request(app.getHttpServer()).get('/api/leak/boom');
    const withMessage = errorSpy.mock.calls.filter((args) => String(args[0]).includes('hunter2'));
    expect(withMessage).toHaveLength(1);
    expect(String(withMessage[0][1])).toContain('Error: ' + SECRET_MESSAGE);
  });

  it('a 2 MB JSON body answers 413 and a malformed JSON body answers 400', async () => {
    const big = JSON.stringify({ pad: 'x'.repeat(2 * 1024 * 1024) });
    const tooLarge = await request(app.getHttpServer())
      .post('/api/leak/echo')
      .set('content-type', 'application/json')
      .send(big);
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.body.error).toBe('Payload Too Large');

    const malformed = await request(app.getHttpServer())
      .post('/api/leak/echo')
      .set('content-type', 'application/json')
      .send('{');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error).toBe('Bad Request');
    expect(logged(warnSpy).some((line) => line.startsWith('✕ POST /api/leak/echo 413'))).toBe(true);
  });

  it('a BadRequestException keeps its own message', async () => {
    const res = await request(app.getHttpServer()).get('/api/leak/bad');
    expect(res.status).toBe(400);
    expect(res.body.detail).toBe('bad input');

    const busy = await request(app.getHttpServer()).get('/api/leak/busy');
    expect(busy.status).toBe(503);
    expect(busy.body.detail).toBe('Too many searches are running. Retry in a few seconds.');
  });

  it('publicMessage(new Error("secret")) has no "secret"; for new BadRequestException("bad input") it is "bad input"', () => {
    expect(publicMessage(new Error('secret'), 'r-1')).toBe('Internal error (request r-1)');
    expect(publicMessage(new Error('secret'))).not.toContain('secret');
    expect(publicMessage(new BadRequestException('bad input'))).toBe('bad input');
  });
});
