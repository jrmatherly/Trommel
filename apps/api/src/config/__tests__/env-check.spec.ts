import * as fs from 'fs';
import * as path from 'path';

import { DEFAULT_SEARCH_CATEGORIES } from '@ever-jobs/models';

import { assertEnv, BOOLEAN_ENV_VARS, REMOVED_DEFAULT_SETTINGS, warnRemovedSettings } from '../env-check';
import configuration from '../configuration';

/**
 * Spec 10003 fix wave B — a malformed security setting stops the boot instead
 * of turning the control off.
 */
describe('assertEnv', () => {
  it('accepts an empty environment', () => {
    expect(() => assertEnv({})).not.toThrow();
  });

  describe.each(BOOLEAN_ENV_VARS)('%s', (name) => {
    it.each(['true', 'TRUE', 'false', '0', '1', 'yes', 'Off', 'true ', ' true', 'true\n', 'true\r\n', '﻿true'])(
      'accepts %j',
      (value) => {
        expect(() => assertEnv({ [name]: value })).not.toThrow();
      },
    );

    it.each(['"true"', "'true'", 'true # c', 'enabled', 'null', 'true​', '', '  ', '\t', '\n'])(
      'refuses %j and names it',
      (value) => {
        expect(() => assertEnv({ [name]: value })).toThrow(name);
      },
    );

    it('says a blank value is blank', () => {
      expect(() => assertEnv({ [name]: '' })).toThrow(`${name} is set but blank`);
    });

    it('accepts it unset', () => {
      expect(() => assertEnv({ [name]: undefined })).not.toThrow();
    });
  });

  it.each(['# Comma-separated list of valid API keys', 'k1 # my key, rotate', 'Bearer abc', '"abc"', "k'1", 'kéy'])(
    'refuses API_KEYS=%j without printing it',
    (value) => {
      let message = '';
      try {
        assertEnv({ API_KEYS: value });
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message).toContain('API_KEYS entry 1');
      for (const part of value.split(',')) expect(message).not.toContain(part.trim());
    },
  );

  it.each(['a', 'short77', 'dev-api-key-12345, b'])('refuses a key under 8 characters in API_KEYS=%j without printing it', (value) => {
    let message = '';
    try {
      assertEnv({ API_KEYS: value });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/API_KEYS entry \d of \d is shorter than 8 characters/);
    expect(message).not.toContain('short77');
  });

  it.each(['abcdefgh, 12345678,', 'abc+/def==', '3f2b6c1e-8d4a-4f0e-9c3b-2a1d5e6f7a8b', 'dev-api-key-12345', 'sk_live_x.y.z', ''])(
    'accepts API_KEYS=%j',
    (value) => {
      expect(() => assertEnv({ API_KEYS: value })).not.toThrow();
    },
  );

  it.each(['0', '-1', '1.5', '2147484', '60 # c', 'x'])('refuses RATE_LIMIT_TIMEFRAME=%j', (value) => {
    expect(() => assertEnv({ RATE_LIMIT_TIMEFRAME: value })).toThrow('RATE_LIMIT_TIMEFRAME');
  });

  it.each(['1', '60', '2147483', ' ', ''])('accepts RATE_LIMIT_TIMEFRAME=%j', (value) => {
    expect(() => assertEnv({ RATE_LIMIT_TIMEFRAME: value })).not.toThrow();
  });

  it.each(['0', '-1', '2.5'])('refuses RATE_LIMIT_REQUESTS=%j', (value) => {
    expect(() => assertEnv({ RATE_LIMIT_REQUESTS: value })).toThrow('RATE_LIMIT_REQUESTS');
  });

  it.each(['0', '-1', '1.5', '60001', '2s', 'x'])('refuses CACHE_OP_TIMEOUT_MS=%j (Spec 10006)', (value) => {
    expect(() => assertEnv({ CACHE_OP_TIMEOUT_MS: value })).toThrow('CACHE_OP_TIMEOUT_MS');
  });

  it.each(['1', '2000', '60000', ''])('accepts CACHE_OP_TIMEOUT_MS=%j', (value) => {
    expect(() => assertEnv({ CACHE_OP_TIMEOUT_MS: value })).not.toThrow();
  });

  // Spec 10013 — integer settings refuse a bad value at boot instead of silently using the default.
  describe.each([
    ['PORT', 1, 65535],
    ['CACHE_EXPIRY', 1, Number.MAX_SAFE_INTEGER],
    ['CACHE_MAX_ITEMS', 1, Number.MAX_SAFE_INTEGER],
    ['EVER_JOBS_SEARCH_CONCURRENCY', 1, Number.MAX_SAFE_INTEGER],
  ])('%s (Spec 10013)', (name, min, max) => {
    it('accepts the bottom of its range and a blank value', () => {
      expect(() => assertEnv({ [name]: String(min) })).not.toThrow();
      expect(() => assertEnv({ [name]: '' })).not.toThrow();
    });

    it.each([String(min - 1), '1.5', 'abc'])('refuses %j, naming its own range', (value) => {
      expect(() => assertEnv({ [name]: value })).toThrow(`${name}=${JSON.stringify(value)} is not a whole number from ${min} to ${max}`);
    });
  });

  it('refuses PORT=65536 (Spec 10013)', () => {
    expect(() => assertEnv({ PORT: '65536' })).toThrow('from 1 to 65535');
  });

  it('accepts EVER_JOBS_SEARCH_CONCURRENCY=1000, which the fan-out clamps (Spec 10013)', () => {
    expect(() => assertEnv({ EVER_JOBS_SEARCH_CONCURRENCY: '1000' })).not.toThrow();
  });

  it.each(['authorization', 'Authorization', ' AUTHORIZATION '])('refuses API_KEY_HEADER_NAME=%j (Spec 10005)', (value) => {
    expect(() => assertEnv({ API_KEY_HEADER_NAME: value })).toThrow('API_KEY_HEADER_NAME');
  });

  it.each(['x-api-key', 'X-Custom', ''])('accepts API_KEY_HEADER_NAME=%j', (value) => {
    expect(() => assertEnv({ API_KEY_HEADER_NAME: value })).not.toThrow();
  });

  describe('REDIS_URL (Spec 10006)', () => {
    const SECRET = 'Xq7pw';
    const thrown = (env: Record<string, string>): string => {
      try {
        assertEnv(env);
      } catch (e) {
        return (e as Error).message;
      }
      return '';
    };

    it.each([undefined, '', '   ', '\n'])('skips the check for %j', (value) => {
      expect(() => assertEnv({ REDIS_URL: value })).not.toThrow();
    });

    it.each([
      'redis://redis:6379',
      `redis://default:${SECRET}@redis:6379/2`,
      `rediss://user:${SECRET}%2Fz@cache.example:6380/0`,
      'redis://h/',
      ' redis://h:6379 ',
      `rediss://u:${SECRET}@[2001:db8::1]:6380/3`,
      'redis://user@h',
      `redis://:${SECRET}@h:6379`,
    ])('accepts %j', (value) => {
      expect(() => assertEnv({ REDIS_URL: value })).not.toThrow();
    });

    it.each([
      `redis://default:${SECRET}/z@h:6379`,
      `redis://default:123/${SECRET}@h:6379`,
      `redis://default:12345?${SECRET}@h`,
      `redis://default:${SECRET}#z@h:6379`,
      `redis://default:${SECRET}@h:99999`,
      `http://default:${SECRET}@h:6379`,
      `redis://${SECRET}/abc`,
      `redis:${SECRET}`,
      'redis://',
      SECRET,
      `redis://default:${SECRET}%zz@h`,
    ])('refuses %j without printing it', (value) => {
      const message = thrown({ REDIS_URL: value });
      expect(message).toContain('REDIS_URL is not a valid redis:// or rediss:// URL (value not shown)');
      expect(message.split(SECRET).length - 1).toBe(0);
    });

    it('checks it with the cache off', () => {
      expect(() => assertEnv({ ENABLE_CACHE: 'false', REDIS_URL: 'redis:' })).toThrow('REDIS_URL');
    });
  });

  it('names every bad variable in one error', () => {
    expect(() => assertEnv({ ENABLE_API_KEY_AUTH: '"true"', RATE_LIMIT_TIMEFRAME: '0' })).toThrow(
      /ENABLE_API_KEY_AUTH.*RATE_LIMIT_TIMEFRAME/,
    );
  });

  it('gives the flag hint only when a flag is wrong', () => {
    expect(() => assertEnv({ ENABLE_API_KEY_AUTH: '"true"' })).toThrow('Remove quotes');
    expect(() => assertEnv({ RATE_LIMIT_TIMEFRAME: '0' })).not.toThrow('Remove quotes');
    expect(() => assertEnv({ RATE_LIMIT_TIMEFRAME: '0' })).toThrow('RATE_LIMIT_TIMEFRAME');
  });

  // A flag upstream adds to configuration.ts later must not stay lenient unnoticed.
  const PARSE_BOOL_CALL = /parseBool\(\s*process\.env\.([A-Z0-9_]+)/g;

  it('covers every parseBool flag in configuration.ts', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '..', 'configuration.ts'), 'utf8');
    const names = [...source.matchAll(PARSE_BOOL_CALL)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(0);
    expect(BOOLEAN_ENV_VARS).toEqual(expect.arrayContaining(names));
  });

  it('the drift guard also sees a line-wrapped parseBool call', () => {
    const wrapped = 'enabled: parseBool(\n      process.env.NEW_FLAG,\n      false,\n    ),';
    expect([...wrapped.matchAll(PARSE_BOOL_CALL)].map((m) => m[1])).toEqual(['NEW_FLAG']);
  });
});

describe('configuration() with sloppy flags', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('reads "true " as on', () => {
    process.env.ENABLE_API_KEY_AUTH = 'true ';
    expect(configuration().auth.enabled).toBe(true);
  });

  it('stops on a quoted flag', () => {
    process.env.ENABLE_API_KEY_AUTH = '"true"';
    expect(() => configuration()).toThrow('ENABLE_API_KEY_AUTH');
  });

  it('stops on a blank ENABLE_API_KEY_AUTH and names it', () => {
    process.env.ENABLE_API_KEY_AUTH = '';
    expect(() => configuration()).toThrow('ENABLE_API_KEY_AUTH is set but blank');
  });

  it('reads a blank RATE_LIMIT_REQUESTS as the default', () => {
    process.env.RATE_LIMIT_REQUESTS = ' ';
    expect(configuration().rateLimit.maxRequests).toBe(100);
  });

  it('reads CACHE_OP_TIMEOUT_MS, 2000 when unset (Spec 10006)', () => {
    delete process.env.CACHE_OP_TIMEOUT_MS;
    expect(configuration().cache.opTimeoutMs).toBe(2000);
    process.env.CACHE_OP_TIMEOUT_MS = '750';
    expect(configuration().cache.opTimeoutMs).toBe(750);
  });

  it('reads a whitespace REDIS_URL as no Redis (Spec 10006)', () => {
    process.env.REDIS_URL = ' ';
    expect(configuration().cache.redisUrl).toBeNull();
  });
});

// Spec 10014 made it an escape hatch; Spec 10026 removed `allow` in 0.8.0.
describe('EVER_JOBS_EMPTY_SEARCH', () => {
  it.each(['refuse', ' Refuse ', '', undefined])('boots with %p', (value) => {
    expect(() => assertEnv({ EVER_JOBS_EMPTY_SEARCH: value })).not.toThrow();
  });

  it.each(['allow', ' ALLOW '])('stops the boot on %p and says it was removed', (value) => {
    let message = '';
    try {
      assertEnv({ EVER_JOBS_EMPTY_SEARCH: value });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('EVER_JOBS_EMPTY_SEARCH=allow was removed in 0.8.0 (Spec 10026)');
    expect(message).toContain(JSON.stringify(DEFAULT_SEARCH_CATEGORIES));
  });

  it('stops the boot on any other value', () => {
    expect(() => assertEnv({ EVER_JOBS_EMPTY_SEARCH: 'maybe' })).toThrow(
      /EVER_JOBS_EMPTY_SEARCH="maybe" is not refuse/,
    );
  });

  it('is not read into the configuration', () => {
    expect(configuration().search).not.toHaveProperty('emptySelection');
  });
});

// Spec 10030 §2.1 — LOG_LEVEL filters the API's log levels; an unknown value stops the boot.
describe('LOG_LEVEL', () => {
  it.each([undefined, '', 'error', 'warn', 'info', 'debug', 'verbose', ' DEBUG ', 'Warn'])('boots with %p', (value) => {
    expect(() => assertEnv({ LOG_LEVEL: value })).not.toThrow();
  });

  it('stops the boot on an unknown value and names the accepted ones', () => {
    expect(() => assertEnv({ LOG_LEVEL: 'loud' })).toThrow(
      'LOG_LEVEL="loud" is not error, warn, info, debug or verbose',
    );
  });

  it('is not read into the configuration', () => {
    expect(configuration()).not.toHaveProperty('logLevel');
  });
});

// Spec 10030 §2.2 — the five DEFAULT_* settings were read by nothing and are removed.
describe('removed DEFAULT_* settings', () => {
  const ALL_SET = {
    DEFAULT_SITE_NAMES: 'linkedin,indeed',
    DEFAULT_RESULTS_WANTED: '20',
    DEFAULT_DISTANCE: '50',
    DEFAULT_DESCRIPTION_FORMAT: 'markdown',
    DEFAULT_COUNTRY: 'SECRET-COUNTRY',
  };

  it('lists the five', () => {
    expect([...REMOVED_DEFAULT_SETTINGS]).toEqual(Object.keys(ALL_SET));
  });

  it.each([
    ['DEFAULT_RESULTS_WANTED', 'abc'],
    ['DEFAULT_DISTANCE', '-1'],
  ])('a bad %s no longer stops the boot', (name, value) => {
    expect(() => assertEnv({ [name]: value })).not.toThrow();
  });

  it('are not read into the configuration', () => {
    expect(configuration()).not.toHaveProperty('defaults');
  });

  it('warns once for each one that is set, without its value', () => {
    const warn = jest.fn();
    warnRemovedSettings(ALL_SET, { warn });
    expect(warn).toHaveBeenCalledTimes(5);
    expect(warn).toHaveBeenCalledWith(
      'DEFAULT_COUNTRY has no effect and was removed in 0.9.0 (Spec 10030); remove it. ' +
        'A request sets its own value; see docs/UPGRADE_GUIDE.md',
    );
    for (const [name, value] of Object.entries(ALL_SET)) {
      expect(warn.mock.calls.some(([message]) => message.startsWith(`${name} has no effect`))).toBe(true);
      expect(warn.mock.calls.some(([message]) => message.includes(value))).toBe(false);
    }
  });

  it('warns for none when they are unset or blank', () => {
    const warn = jest.fn();
    warnRemovedSettings({ DEFAULT_COUNTRY: '', DEFAULT_DISTANCE: '  ' }, { warn });
    warnRemovedSettings({}, { warn });
    expect(warn).not.toHaveBeenCalled();
  });
});
