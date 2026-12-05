import { Global, Logger, Module } from '@nestjs/common';
import { CacheModule } from '@nestjs/cache-manager';
import { ConfigModule, ConfigService } from '@nestjs/config';
import Keyv from 'keyv';
import { CacheableMemory } from 'cacheable';
import { CacheService } from './cache.service';

/**
 * Logs each distinct store error at warn, at most once a minute (Spec 10006).
 * A failed write used to look like a success because nothing listened.
 */
export function storeErrorLogger(logger: Logger, maxMessages = 50, intervalMs = 60_000) {
  const lastLogged = new Map<string, number>();
  return (error: unknown): void => {
    // An AggregateError from a dual-stack connect has an empty message; its code still says why.
    const message =
      error instanceof Error ? error.message || (error as NodeJS.ErrnoException).code || error.name : String(error);
    const now = Date.now();
    const last = lastLogged.get(message);
    if (last !== undefined && now - last < intervalMs) return;
    lastLogged.delete(message);
    if (lastLogged.size >= maxMessages) lastLogged.delete(lastLogged.keys().next().value!);
    lastLogged.set(message, now);
    logger.warn(`Cache store error: ${message}`);
  };
}

/**
 * Global cache module with optional Redis support.
 *
 * - When REDIS_URL is set → uses Redis as backing store (scalable, persistent)
 * - When unset → falls back to in-memory store (no extra infra required)
 *
 * Environment variables:
 *   ENABLE_CACHE   – enable/disable caching (default: false)
 *   CACHE_EXPIRY   – TTL in seconds (default: 3600)
 *   REDIS_URL      – Redis connection string (optional, e.g. redis://localhost:6379)
 *   CACHE_MAX_ITEMS – max entries for in-memory store (default: 500)
 *   CACHE_OP_TIMEOUT_MS – longest one Redis read or write may take (default: 2000)
 */
@Global()
@Module({
  imports: [
    CacheModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: async (config: ConfigService) => {
        const redisUrl = config.get<string>('cache.redisUrl');
        const ttl = config.get<number>('cache.expirySec', 3600) * 1000; // ms
        const max = config.get<number>('cache.maxItems', 500);

        if (redisUrl) {
          // Dynamically import the Redis (Keyv) store only when needed.
          // cache-manager v6+ is Keyv-based — `cache-manager-redis-yet`
          // (the old `redisStore`) is replaced by `@keyv/redis`.
          const { default: KeyvRedis } = await import('@keyv/redis');
          // Spec 10006: fail fast while Redis is unreachable instead of queueing
          // commands forever. An options object, not the URL string, drops the
          // adapter's own reconnect strategy and keeps the client's default.
          const timeoutMs = config.get<number>('cache.opTimeoutMs', 2000);
          const store = new KeyvRedis(
            { url: redisUrl, socket: { connectTimeout: timeoutMs }, disableOfflineQueue: true },
            { connectionTimeout: timeoutMs },
          );
          const keyv = new Keyv({ store, ttl });
          keyv.on('error', storeErrorLogger(new Logger('AppCacheModule')));
          // `as any`: keyv ships dual CJS/ESM builds whose `Keyv` types differ
          // by a private `_ttl`, so our `Keyv[]` doesn't structurally match the
          // copy @nestjs/cache-manager resolves. Runtime is identical.
          return {
            stores: [keyv] as any,
            ttl,
          };
        }

        // Default: bounded in-memory store (LRU-capped at `max`).
        return {
          stores: [
            new Keyv({ store: new CacheableMemory({ ttl, lruSize: max }) }),
          ] as any,
          ttl,
        };
      },
    }),
  ],
  providers: [CacheService],
  exports: [CacheService, CacheModule],
})
export class AppCacheModule {}
