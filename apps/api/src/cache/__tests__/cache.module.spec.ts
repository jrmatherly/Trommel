import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Cache } from 'cache-manager';

import { MetricsModule } from '../../metrics/metrics.module';
import { AppCacheModule, storeErrorLogger } from '../cache.module';

/** Spec 10006 §4.2: client options that fail fast, and store errors in the log. */
describe('AppCacheModule with REDIS_URL', () => {
  const URL = 'redis://default:Xq7pw@redis.invalid:6379';

  async function build(opTimeoutMs: number) {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ cache: { enabled: true, expirySec: 60, redisUrl: URL, maxItems: 10, opTimeoutMs } })],
        }),
        MetricsModule,
        AppCacheModule,
      ],
    }).compile();
    const keyv = moduleRef.get<Cache>(CACHE_MANAGER).stores[0] as any;
    return { moduleRef, keyv };
  }

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('builds the Redis client with the three options from the limit', async () => {
    const { moduleRef, keyv } = await build(750);
    const options = keyv.store.client.options;
    expect(options.socket.connectTimeout).toBe(750);
    expect(options.disableOfflineQueue).toBe(true);
    expect(keyv.store.connectionTimeout).toBe(750);
    expect(keyv.store.client.isOpen).toBe(false);
    await moduleRef.close();
  });

  it('logs a store error once a minute per message, never the URL', async () => {
    jest.useFakeTimers();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { moduleRef, keyv } = await build(2000);

    keyv.emit('error', new Error('connect ECONNREFUSED 10.0.0.9:6379'));
    keyv.emit('error', new Error('connect ECONNREFUSED 10.0.0.9:6379'));
    keyv.emit('error', new Error('WRONGPASS invalid username-password pair'));
    expect(warn).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(60_000);
    keyv.emit('error', new Error('connect ECONNREFUSED 10.0.0.9:6379'));
    expect(warn).toHaveBeenCalledTimes(3);

    const logged = warn.mock.calls.map((c) => String(c[0])).join('\n');
    expect(logged).not.toContain('Xq7pw');
    expect(logged).not.toContain(URL);
    await moduleRef.close();
  });
});

describe('storeErrorLogger', () => {
  it('remembers at most the given number of messages', () => {
    const logger = { warn: jest.fn() } as unknown as Logger;
    const log = storeErrorLogger(logger, 2);
    log(new Error('a'));
    log(new Error('b'));
    log(new Error('c')); // evicts a
    log(new Error('a')); // logged again
    log(new Error('c')); // still remembered
    expect((logger.warn as jest.Mock).mock.calls.map((c) => c[0])).toEqual([
      'Cache store error: a',
      'Cache store error: b',
      'Cache store error: c',
      'Cache store error: a',
    ]);
  });

  it('names an error whose message is empty by its code', () => {
    const logger = { warn: jest.fn() } as unknown as Logger;
    const refused = Object.assign(new AggregateError([], ''), { code: 'ECONNREFUSED' });
    storeErrorLogger(logger)(refused);
    expect(logger.warn).toHaveBeenCalledWith('Cache store error: ECONNREFUSED');
  });
});
