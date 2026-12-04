import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Membership test that takes the same time wherever (and whether) the key
 * matches: every entry is compared, as fixed-length SHA-256 digests. A
 * non-string candidate (a repeated header can arrive as an array) never matches.
 */
export function keyListIncludes(keys: readonly string[], candidate: unknown): boolean {
  if (typeof candidate !== 'string') return false;
  const wanted = createHash('sha256').update(candidate, 'utf8').digest();
  let found = false;
  for (const key of keys) {
    const digest = createHash('sha256').update(key, 'utf8').digest();
    if (timingSafeEqual(digest, wanted)) found = true;
  }
  return found;
}

/**
 * The boot log line for API key auth; auth on with no keys is an error (Spec 10002),
 * and auth off in production is a warning (Spec 10003).
 */
export function authBootLine(
  enabled: boolean,
  keyCount: number,
  production = process.env.NODE_ENV === 'production',
): { level: 'log' | 'warn' | 'error'; message: string } {
  if (!enabled) return { level: production ? 'warn' : 'log', message: '🔑 API key auth: disabled' };
  if (keyCount === 0) {
    return {
      level: 'error',
      message:
        '🔑 API key auth: ENABLED but API_KEYS is empty. Every /api request answers 503 until a key is set.',
    };
  }
  return { level: 'log', message: `🔑 API key auth: ENABLED (${keyCount} keys)` };
}
