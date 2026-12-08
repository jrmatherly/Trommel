/**
 * Boot-time check of the settings that guard the API (Spec 10003, fix wave B).
 *
 * `configuration.ts` reads any flag value but true/1/yes/on as false, so
 * `ENABLE_API_KEY_AUTH="true"` or `true # comment` used to turn auth off over
 * the image default. A flag set but blank read as the app default the same way.
 * This refuses such values instead, with one error that names every bad
 * variable and never prints an API key. An unset flag still means the default.
 */

import { RAW_CAPTURE_MIN_SECRET_LENGTH } from '@ever-jobs/common';
import { DEFAULT_SEARCH_CATEGORIES } from '@ever-jobs/models';

import { MARKETS_ENV_VAR, parseMarkets } from '@ever-jobs/plugin';
import { isLogLevelName, LOG_LEVEL_NAMES } from './log-level-config';
import { MAX_LOG_REPEAT_MINUTES } from '../jobs/source-log-level';

type Env = Readonly<Record<string, string | undefined>>;

/** Every flag `configuration.ts` passes to `parseBool`, plus `ENABLE_GRAPHQL` (graphql-config.ts). */
export const BOOLEAN_ENV_VARS = [
  'ENABLE_API_KEY_AUTH',
  'RATE_LIMIT_ENABLED',
  'EVER_JOBS_ALLOW_CALLER_INSECURE_TLS',
  'ENABLE_CACHE',
  'GRAPHQL_PLAYGROUND',
  'ENABLE_METRICS',
  'ENABLE_PLUGINS',
  'EVER_JOBS_CLASSIFY_CAREER_LEVEL',
  'ENABLE_SWAGGER',
  'ENABLE_SCALAR',
  'ENABLE_GRAPHQL',
] as const;

const BOOLEAN_WORDS = ['true', 'false', '1', '0', 'yes', 'no', 'on', 'off'];

/** Printable ASCII (0x21-0x7E) without `"` (0x22), `#` (0x23) or `'` (0x27). */
const API_KEY = /^[\x21\x24-\x26\x28-\x7E]+$/;

/** Above 2^31 - 1 ms the throttler's timer overflows and the limit stops working. */
const MAX_RATE_LIMIT_TIMEFRAME_SEC = 2147483;

const isBlank = (v: string | undefined): boolean => v === undefined || v.trim() === '';

/** `new URL` alone accepts `redis://u:123/pw@h`, a password with an unencoded `/`, as host `u`. */
function isRedisUrl(value: string): boolean {
  try {
    const url = new URL(value);
    decodeURIComponent(url.username);
    decodeURIComponent(url.password);
    return (
      (url.protocol === 'redis:' || url.protocol === 'rediss:') &&
      url.hostname !== '' &&
      /^\/?\d*$/.test(url.pathname) &&
      url.search === '' &&
      url.hash === ''
    );
  } catch {
    // Not rethrown: Node's error carries the URL.
    return false;
  }
}

export function assertEnv(env: Env): void {
  const problems: string[] = [];

  for (const name of BOOLEAN_ENV_VARS) {
    const v = env[name];
    if (v === undefined) continue;
    if (v.trim() === '') {
      problems.push(`${name} is set but blank; write true or false, or remove the line`);
    } else if (!BOOLEAN_WORDS.includes(v.trim().toLowerCase())) {
      problems.push(`${name}=${JSON.stringify(v)} is not true/false (also 1/0, yes/no, on/off)`);
    }
  }

  const flagProblems = problems.length;

  const keys = (env.API_KEYS ?? '').split(',').map((k) => k.trim()).filter(Boolean);
  keys.forEach((key, i) => {
    if (!API_KEY.test(key)) {
      problems.push(
        `API_KEYS entry ${i + 1} of ${keys.length} holds a space, #, quote or non-printable character (a pasted comment?)`,
      );
    } else if (key.length < RAW_CAPTURE_MIN_SECRET_LENGTH) {
      // A shorter key is not scrubbed from raw capture.
      problems.push(
        `API_KEYS entry ${i + 1} of ${keys.length} is shorter than ${RAW_CAPTURE_MIN_SECRET_LENGTH} characters`,
      );
    }
  });

  const checkInt = (name: string, max: number, min = 1): void => {
    const v = env[name];
    if (isBlank(v)) return;
    const n = Number(v!.trim());
    if (!/^\d+$/.test(v!.trim()) || n < min || n > max) {
      problems.push(`${name}=${JSON.stringify(v)} is not a whole number from ${min} to ${max}`);
    }
  };
  checkInt('RATE_LIMIT_REQUESTS', Number.MAX_SAFE_INTEGER);
  checkInt('RATE_LIMIT_TIMEFRAME', MAX_RATE_LIMIT_TIMEFRAME_SEC);
  checkInt('CACHE_OP_TIMEOUT_MS', 60000);
  // Spec 10013 — configuration.ts would otherwise use a typo's default, or a negative value, silently.
  checkInt('PORT', 65535);
  checkInt('CACHE_EXPIRY', Number.MAX_SAFE_INTEGER);
  checkInt('CACHE_MAX_ITEMS', Number.MAX_SAFE_INTEGER);
  checkInt('EVER_JOBS_SEARCH_CONCURRENCY', Number.MAX_SAFE_INTEGER);
  // Spec 10044 — 0 logs every failure line at its level.
  checkInt('EVER_JOBS_LOG_REPEAT_MINUTES', MAX_LOG_REPEAT_MINUTES, 0);

  // Spec 10026 — `allow` (Spec 10014's escape hatch) was removed; a search that names no source is always a 400.
  const emptySearch = env.EVER_JOBS_EMPTY_SEARCH?.trim().toLowerCase();
  if (emptySearch === 'allow') {
    problems.push(
      'EVER_JOBS_EMPTY_SEARCH=allow was removed in 0.8.0 (Spec 10026): a search that names no source is always a 400. ' +
        `Unset EVER_JOBS_EMPTY_SEARCH, and send siteCategories ${JSON.stringify(DEFAULT_SEARCH_CATEGORIES)} to search every default source`,
    );
  } else if (emptySearch && emptySearch !== 'refuse') {
    problems.push(`EVER_JOBS_EMPTY_SEARCH=${JSON.stringify(env.EVER_JOBS_EMPTY_SEARCH)} is not refuse`);
  }

  // Spec 10030 — main.ts keeps every level for an unknown value, so this error is printed.
  // Spec 10032 — every code must be an ISO 3166-1 alpha-2 code.
  const { unknown: unknownMarkets } = parseMarkets(env[MARKETS_ENV_VAR]);
  if (unknownMarkets.length > 0) {
    problems.push(
      `${MARKETS_ENV_VAR}=${JSON.stringify(env[MARKETS_ENV_VAR])} names ${unknownMarkets.map((c) => JSON.stringify(c)).join(', ')}, not an ISO 3166-1 alpha-2 code (for example US, GB, DE)`,
    );
  }

  if (!isBlank(env.LOG_LEVEL) && !isLogLevelName(env.LOG_LEVEL!)) {
    const names = `${LOG_LEVEL_NAMES.slice(0, -1).join(', ')} or ${LOG_LEVEL_NAMES[LOG_LEVEL_NAMES.length - 1]}`;
    problems.push(`LOG_LEVEL=${JSON.stringify(env.LOG_LEVEL)} is not ${names}`);
  }

  // The key header and `Authorization: Bearer` would be one header, so every Bearer request a conflict.
  if (env.API_KEY_HEADER_NAME?.trim().toLowerCase() === 'authorization') {
    problems.push('API_KEY_HEADER_NAME cannot be Authorization, which carries the Bearer key; use another name or leave it unset');
  }

  // The cache module hands this to the Redis client, whose parse error prints the whole URL.
  const redisUrl = env.REDIS_URL?.trim();
  if (redisUrl && !isRedisUrl(redisUrl)) {
    problems.push('REDIS_URL is not a valid redis:// or rediss:// URL (value not shown)');
  }

  if (problems.length > 0) {
    const hint =
      flagProblems > 0
        ? ' Remove quotes and any comment from these lines; a flag that is set needs a bare true or false.'
        : '';
    throw new Error(`Invalid environment: ${problems.join('; ')}.${hint}`);
  }
}

/** Settings that were read by nothing and are removed in 0.9.0 (Spec 10030). */
export const REMOVED_DEFAULT_SETTINGS = [
  'DEFAULT_SITE_NAMES',
  'DEFAULT_RESULTS_WANTED',
  'DEFAULT_DISTANCE',
  'DEFAULT_DESCRIPTION_FORMAT',
  'DEFAULT_COUNTRY',
] as const;

/**
 * One warning for each removed setting that is still set (Spec 10030). A
 * warning, not a refusal: the settings never did anything. The value is not printed.
 */
export function warnRemovedSettings(env: Env, logger: { warn(message: string): void }): void {
  for (const name of REMOVED_DEFAULT_SETTINGS) {
    if (isBlank(env[name])) continue;
    logger.warn(
      `${name} has no effect and was removed in 0.9.0 (Spec 10030); remove it. ` +
        'A request sets its own value; see docs/UPGRADE_GUIDE.md',
    );
  }
}
