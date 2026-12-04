/**
 * Spec 10005 §4.2: the key a request carries, in the key header or as
 * `Authorization: Bearer`, and the 400 for a request that carries both.
 */
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { requireSingleKey, resolveRequestKey } from '../request-key';

function makeConfig(headerName?: string): ConfigService {
  return {
    get: <T>(key: string, fallback?: T): T =>
      (key === 'auth.headerName' && headerName !== undefined ? headerName : fallback) as T,
  } as unknown as ConfigService;
}

const req = (headers: Record<string, string>): Request => ({ headers }) as unknown as Request;

describe('resolveRequestKey', () => {
  const config = makeConfig();

  it.each<[string, Record<string, string>, ReturnType<typeof resolveRequestKey>]>([
    ['the key header only', { 'x-api-key': 'k1' }, { kind: 'key', value: 'k1' }],
    ['Bearer only', { authorization: 'Bearer k1' }, { kind: 'key', value: 'k1' }],
    ['both, equal values', { 'x-api-key': 'k1', authorization: 'Bearer k1' }, { kind: 'conflict' }],
    ['both, different values', { 'x-api-key': 'k1', authorization: 'Bearer k2' }, { kind: 'conflict' }],
    ['a wrong key header and no Bearer', { 'x-api-key': 'wrong' }, { kind: 'key', value: 'wrong' }],
    ['a wrong key header and a valid Bearer', { 'x-api-key': 'wrong', authorization: 'Bearer k1' }, { kind: 'conflict' }],
    ['Bearer with an empty token', { authorization: 'Bearer' }, { kind: 'key', value: '' }],
    ['Bearer with only spaces after it', { authorization: 'Bearer   ' }, { kind: 'key', value: '' }],
    ['Basic, which is ignored', { authorization: 'Basic abc' }, { kind: 'none' }],
    ['Digest, which is ignored', { authorization: 'Digest username="u"' }, { kind: 'none' }],
    ['Basic beside the key header, not a conflict', { 'x-api-key': 'k1', authorization: 'Basic abc' }, { kind: 'key', value: 'k1' }],
    ['neither', {}, { kind: 'none' }],
    ['the key header present and empty', { 'x-api-key': '' }, { kind: 'none' }],
    ['an empty key header with a valid Bearer', { 'x-api-key': '', authorization: 'Bearer k1' }, { kind: 'key', value: 'k1' }],
  ])('%s', (_name, headers, expected) => {
    expect(resolveRequestKey(config, req(headers))).toEqual(expected);
  });

  it.each(['bearer k1', 'BEARER k1', 'Bearer k1', '  Bearer   k1  '])('matches the scheme in %j', (value) => {
    expect(resolveRequestKey(config, req({ authorization: value }))).toEqual({ kind: 'key', value: 'k1' });
  });

  it('does not read a scheme that only starts with Bearer', () => {
    expect(resolveRequestKey(config, req({ authorization: 'Bearerk1' }))).toEqual({ kind: 'none' });
  });

  it('reads a custom API_KEY_HEADER_NAME, whatever its case', () => {
    const custom = makeConfig('X-Custom');
    expect(resolveRequestKey(custom, req({ 'x-custom': 'k1' }))).toEqual({ kind: 'key', value: 'k1' });
    expect(resolveRequestKey(custom, req({ 'x-api-key': 'k1' }))).toEqual({ kind: 'none' });
    expect(resolveRequestKey(custom, req({ 'x-custom': 'k1', authorization: 'Bearer k1' }))).toEqual({ kind: 'conflict' });
  });

  it('gives none for an undefined request', () => {
    expect(resolveRequestKey(config, undefined)).toEqual({ kind: 'none' });
  });
});

describe('requireSingleKey', () => {
  const config = makeConfig();

  it('returns the key from either header, and undefined for none', () => {
    expect(requireSingleKey(config, req({ 'x-api-key': 'k1' }))).toBe('k1');
    expect(requireSingleKey(config, req({ authorization: 'Bearer k1' }))).toBe('k1');
    expect(requireSingleKey(config, req({ authorization: 'Bearer' }))).toBe('');
    expect(requireSingleKey(config, req({}))).toBeUndefined();
    expect(requireSingleKey(config, undefined)).toBeUndefined();
  });

  it('throws a 400 that names both headers and holds neither key', () => {
    const custom = makeConfig('X-Custom');
    let caught: unknown;
    try {
      requireSingleKey(custom, req({ 'x-custom': 'first-secret', authorization: 'Bearer second-secret' }));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(BadRequestException);
    const body = JSON.stringify((caught as BadRequestException).getResponse());
    expect(body).toContain('x-custom');
    expect(body).toContain('Authorization');
    expect(body).not.toContain('first-secret');
    expect(body).not.toContain('second-secret');
  });
});
