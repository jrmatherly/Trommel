/**
 * Spec 10002 (SEC-13): every comparison of a presented API key goes through
 * `keyListIncludes`, which is constant-time and refuses a non-string.
 */
import { createHash } from 'crypto';
import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { ThrottlerModuleOptions, ThrottlerStorage } from '@nestjs/throttler';
import { ADMIN_AUTH_METADATA_KEY } from '../admin-auth.decorator';
import { ApiKeyGuard } from '../api-key.guard';
import { keyListIncludes } from '../auth-state';
import { GqlThrottlerGuard } from '../gql-throttler.guard';

jest.mock('../auth-state', () => {
  const actual = jest.requireActual('../auth-state');
  return { ...actual, keyListIncludes: jest.fn(actual.keyListIncludes) };
});

const spy = keyListIncludes as jest.MockedFunction<typeof keyListIncludes>;
const KEYS = ['k1', 'k2'];

function config(enabled: boolean): ConfigService {
  return new ConfigService({ auth: { enabled, apiKeys: KEYS, headerName: 'x-api-key' } });
}

function context(headers: Record<string, unknown>): ExecutionContext {
  const handler = (): void => undefined;
  class FakeController {}
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
    getHandler: () => handler,
    getClass: () => FakeController,
  } as unknown as ExecutionContext;
}

function guard(admin: boolean): ApiKeyGuard {
  const reflector = {
    getAllAndOverride: (key: string) => (key === ADMIN_AUTH_METADATA_KEY && admin ? true : undefined),
  } as unknown as Reflector;
  return new ApiKeyGuard(config(true), reflector);
}

beforeEach(() => spy.mockClear());

describe('keys are compared with keyListIncludes', () => {
  it('on the standard path', () => {
    expect(guard(false).canActivate(context({ 'x-api-key': 'k2' }))).toBe(true);
    expect(spy).toHaveBeenCalledWith(KEYS, 'k2');
  });

  it('on the admin path', () => {
    expect(guard(true).canActivate(context({ 'x-api-key': 'k1' }))).toBe(true);
    expect(spy).toHaveBeenCalledWith(KEYS, 'k1');
  });

  it('in the throttler, which still tracks a valid key by its hash', async () => {
    const throttler = new GqlThrottlerGuard(
      { throttlers: [] } as ThrottlerModuleOptions,
      {} as ThrottlerStorage,
      new Reflector(),
      config(true),
    );
    const tracker = await (
      throttler as unknown as { getTracker(r: Record<string, unknown>): Promise<string> }
    ).getTracker({ ip: '10.0.0.1', headers: { 'x-api-key': 'k1' } });
    expect(spy).toHaveBeenCalledWith(KEYS, 'k1');
    expect(tracker).toBe(`key:${createHash('sha256').update('k1').digest('hex')}`);
  });
});

describe('a non-string key is refused, not a 500', () => {
  it('keyListIncludes returns false', () => {
    expect(keyListIncludes(KEYS, ['k1'] as unknown as string)).toBe(false);
    expect(keyListIncludes(KEYS, 42 as unknown as string)).toBe(false);
  });

  it('the guard answers 403 on the standard path and 401 on the admin path', () => {
    expect(() => guard(false).canActivate(context({ 'x-api-key': ['k1'] }))).toThrow(
      new ForbiddenException('Invalid API Key'),
    );
    expect(() => guard(true).canActivate(context({ 'x-api-key': ['k1'] }))).toThrow(
      new UnauthorizedException('Invalid API Key'),
    );
  });
});
