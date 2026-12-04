import * as fs from 'fs';
import * as path from 'path';

import { assertEnv, BOOLEAN_ENV_VARS } from '../env-check';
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

  it.each(['authorization', 'Authorization', ' AUTHORIZATION '])('refuses API_KEY_HEADER_NAME=%j (Spec 10005)', (value) => {
    expect(() => assertEnv({ API_KEY_HEADER_NAME: value })).toThrow('API_KEY_HEADER_NAME');
  });

  it.each(['x-api-key', 'X-Custom', ''])('accepts API_KEY_HEADER_NAME=%j', (value) => {
    expect(() => assertEnv({ API_KEY_HEADER_NAME: value })).not.toThrow();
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
});
