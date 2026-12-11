import 'reflect-metadata';
import { Logger } from '@nestjs/common';

import { CacheService } from '../cache.service';

// Mock CACHE_MANAGER that behaves like an in-memory store
function createMockCacheManager() {
  const store = new Map<string, any>();
  return {
    get: jest.fn(async (key: string) => store.get(key) ?? null),
    set: jest.fn(async (key: string, value: any) => { store.set(key, value); }),
    // cache-manager v6+ (Keyv-based) renamed `reset()` → `clear()`, and
    // `CacheService.clear()` calls `clear()`. This mock only defined `reset()`,
    // so the real call hit `undefined`, threw, and was swallowed by the
    // service's try/catch — making "should clear all entries" fail on a clean
    // checkout and, worse, implying a production bug that does not exist.
    // `Cache.clear()` is present in `cache-manager@7`'s type surface
    // (`dist/index.d.cts`); `reset?()` is the optional legacy alias.
    clear: jest.fn(async () => { store.clear(); }),
    reset: jest.fn(async () => { store.clear(); }),
    del: jest.fn(async (key: string) => { store.delete(key); }),
    _store: store,
  };
}

function createCacheService(
  opts: { enabled?: boolean; expirySec?: number; redisUrl?: string | null; opTimeoutMs?: number } = {},
  cacheManager: any = createMockCacheManager(),
) {
  const config = {
    get: jest.fn((key: string, fallback?: any) => {
      if (key === 'cache.enabled') return opts.enabled ?? true;
      if (key === 'cache.expirySec') return opts.expirySec ?? 3600;
      if (key === 'cache.redisUrl') return opts.redisUrl ?? null;
      if (key === 'cache.opTimeoutMs') return opts.opTimeoutMs ?? fallback;
      return fallback;
    }),
  };
  const metrics = {
    cacheHitsTotal: { inc: jest.fn() },
    cacheMissesTotal: { inc: jest.fn() },
    cacheTimeoutsTotal: { inc: jest.fn() },
  };
  return { 
    service: new CacheService(config as any, metrics as any, cacheManager as any), 
    cacheManager,
    metrics,
  };
}

describe('CacheService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('when enabled', () => {
    let cache: CacheService;
    let mockCm: ReturnType<typeof createMockCacheManager>;

    beforeEach(() => {
      const { service, cacheManager } = createCacheService({ enabled: true, expirySec: 60 });
      cache = service;
      mockCm = cacheManager;
    });

    it('should store and retrieve values', async () => {
      const params = { searchTerm: 'node', endpoint: 'search' };
      await cache.set(params, [{ id: 1 }, { id: 2 }]);

      const result = await cache.get(params);
      expect(result).toEqual([{ id: 1 }, { id: 2 }]);
    });

    it('should return null for missing keys', async () => {
      const result = await cache.get({ searchTerm: 'unknown' });
      expect(result).toBeNull();
    });

    it('should generate same key for same params regardless of order', async () => {
      await cache.set({ a: 1, b: 2 }, 'value');
      const result = await cache.get({ b: 2, a: 1 });
      expect(result).toBe('value');
    });

    it('should ignore null/undefined params in key generation', async () => {
      await cache.set({ a: 1, b: null, c: undefined }, 'value');
      const result = await cache.get({ a: 1 });
      expect(result).toBe('value');
    });

    it('should clear all entries', async () => {
      await cache.set({ a: 1 }, 'v1');
      await cache.set({ b: 2 }, 'v2');
      await cache.clear();

      expect(await cache.get({ a: 1 })).toBeNull();
      expect(await cache.get({ b: 2 })).toBeNull();
    });

    it('should call cacheManager.set with TTL in milliseconds', async () => {
      await cache.set({ key: 'test' }, 'data');
      expect(mockCm.set).toHaveBeenCalledWith(
        expect.any(String),
        'data',
        60_000, // 60 sec * 1000
      );
    });

    it('should report store type as memory when no Redis URL', () => {
      expect(cache.getStoreType()).toBe('memory');
    });
  });

  describe('when enabled with Redis URL', () => {
    it('should report store type as redis', () => {
      const { service } = createCacheService({ enabled: true, redisUrl: 'redis://localhost:6379' });
      expect(service.getStoreType()).toBe('redis');
    });
  });

  describe('when disabled', () => {
    let cache: CacheService;

    beforeEach(() => {
      const { service } = createCacheService({ enabled: false });
      cache = service;
    });

    it('should always return null on get', async () => {
      await cache.set({ a: 1 }, 'value');
      expect(await cache.get({ a: 1 })).toBeNull();
    });
  });

  describe('error resilience', () => {
    it('should handle cache manager errors gracefully on get', async () => {
      const config = {
        get: jest.fn((key: string) => {
          if (key === 'cache.enabled') return true;
          if (key === 'cache.expirySec') return 3600;
          if (key === 'cache.redisUrl') return null;
          return undefined;
        }),
      };
      const metrics = {
        cacheHitsTotal: { inc: jest.fn() },
        cacheMissesTotal: { inc: jest.fn() },
      };
      const brokenCm = {
        get: jest.fn(async () => { throw new Error('Redis connection lost'); }),
        set: jest.fn(async () => { throw new Error('Redis connection lost'); }),
        reset: jest.fn(async () => { throw new Error('Redis connection lost'); }),
      };
      const service = new CacheService(config as any, metrics as any, brokenCm as any);

      // Should not throw — returns null gracefully
      const result = await service.get({ a: 1 });
      expect(result).toBeNull();

      // Should not throw on set either
      await expect(service.set({ a: 1 }, 'val')).resolves.not.toThrow();
    });
  });

  describe('time limit (Spec 10006)', () => {
    const never = () => new Promise<never>(() => undefined);
    let warn: jest.SpyInstance;

    beforeEach(() => {
      jest.useFakeTimers();
      warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => {
      jest.useRealTimers();
      jest.restoreAllMocks();
    });

    const hanging = () => ({ get: jest.fn(never), set: jest.fn(never), clear: jest.fn() });

    it('reads as a miss at the limit, warns once and counts it', async () => {
      const { service, metrics } = createCacheService({ redisUrl: 'redis://u:Xq7pw@h' }, hanging());
      let settled = false;
      const read = service.get({ a: 1 }).finally(() => (settled = true));
      await jest.advanceTimersByTimeAsync(1999);
      expect(settled).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      await expect(read).resolves.toBeNull();
      expect(metrics.cacheTimeoutsTotal.inc).toHaveBeenCalledWith({ op: 'get' });
      expect(metrics.cacheMissesTotal.inc).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain('2000 ms');
      expect(String(warn.mock.calls[0][0])).not.toContain('Xq7pw');
    }, 10_000);

    it('returns from a write at the limit and counts it', async () => {
      const { service, metrics } = createCacheService({ opTimeoutMs: 50 }, hanging());
      const write = service.set({ a: 1 }, 'v');
      await jest.advanceTimersByTimeAsync(50);
      await expect(write).resolves.toBeUndefined();
      expect(metrics.cacheTimeoutsTotal.inc).toHaveBeenCalledWith({ op: 'set' });
      expect(warn).toHaveBeenCalledTimes(1);
    }, 10_000);

    it('leaves no timer behind when the store answers first', async () => {
      const { service, metrics } = createCacheService();
      await service.set({ a: 1 }, 'v');
      expect(await service.get({ a: 1 })).toBe('v');
      expect(jest.getTimerCount()).toBe(0);
      expect(metrics.cacheTimeoutsTotal.inc).not.toHaveBeenCalled();
    }, 10_000);

    it('does not crash on a store that rejects after the limit', async () => {
      let reject!: (e: Error) => void;
      const late = { get: jest.fn(() => new Promise((_, r) => (reject = r))), set: jest.fn(never), clear: jest.fn() };
      const unhandled = jest.fn();
      process.on('unhandledRejection', unhandled);
      try {
        const { service } = createCacheService({}, late);
        const read = service.get({ a: 1 });
        await jest.advanceTimersByTimeAsync(2000);
        await expect(read).resolves.toBeNull();
        reject(new Error('late'));
        await jest.advanceTimersByTimeAsync(0);
        // A real macrotask, so Node has emitted any unhandled rejection by now.
        await new Promise((r) => jest.requireActual<typeof import('timers')>('timers').setImmediate(r));
        expect(unhandled).not.toHaveBeenCalled();
      } finally {
        process.off('unhandledRejection', unhandled);
      }
    }, 10_000);
  });
});

describe('CacheService — versioned keys (Spec 10064)', () => {
  const { API_VERSION } = require('../../version') as { API_VERSION: string };
  const escaped = API_VERSION.replace(/\./g, '\\.');

  it('prefixes every key with the API version, and one version keys the same params alike', async () => {
    const { service, cacheManager } = createCacheService();
    await service.set({ searchTerm: 'node' }, [1]);
    await service.set({ searchTerm: 'node' }, [2]);
    const keys = cacheManager.set.mock.calls.map((c: unknown[]) => c[0]);
    expect(keys[0]).toMatch(new RegExp(`^everjobs:${escaped}:[0-9a-f]{32}$`));
    expect(keys[1]).toBe(keys[0]);
  });

  it('keys the same params differently under another version', async () => {
    const { service, cacheManager } = createCacheService();
    await service.set({ searchTerm: 'node' }, [1]);
    let other = '';
    await jest.isolateModulesAsync(async () => {
      jest.doMock('../../version', () => ({ API_VERSION: '9.9.9' }));
      const { CacheService: Versioned } = require('../cache.service');
      const cm = createMockCacheManager();
      const svc = new Versioned(
        { get: (key: string, fallback?: unknown) => (key === 'cache.enabled' ? true : key === 'cache.expirySec' ? 60 : fallback) },
        { cacheHitsTotal: { inc: jest.fn() }, cacheMissesTotal: { inc: jest.fn() }, cacheTimeoutsTotal: { inc: jest.fn() } },
        cm,
      );
      await svc.set({ searchTerm: 'node' }, [1]);
      other = cm.set.mock.calls[0][0];
    });
    expect(other).toMatch(/^everjobs:9\.9\.9:[0-9a-f]{32}$/);
    expect(other).not.toBe(cacheManager.set.mock.calls[0][0]);
  });
});
