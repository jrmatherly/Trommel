/**
 * Spec 10002 (SEC-2, SEC-13): API key auth fails closed when it is enabled
 * with no keys, and keys are compared in constant time.
 */
import {
  ExecutionContext,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { ApiKeyGuard } from '../api-key.guard';
import { authBootLine } from '../auth-state';
import { PROBE_ROUTE_METADATA_KEY } from '../probe-route.decorator';

function makeContext(headers: Record<string, string> = {}): ExecutionContext {
  const handler = (): void => undefined;
  class FakeController {}
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
    getHandler: () => handler,
    getClass: () => FakeController,
  } as unknown as ExecutionContext;
}

function makeGuard(
  config: Record<string, unknown>,
  probe = false,
): ApiKeyGuard {
  const map: Record<string, unknown> = { 'auth.headerName': 'x-api-key', ...config };
  const configService = {
    get: (key: string, fallback?: unknown) => (map[key] === undefined ? fallback : map[key]),
  } as unknown as ConfigService;
  const reflector = {
    getAllAndOverride: (key: string) =>
      key === PROBE_ROUTE_METADATA_KEY && probe ? true : undefined,
  } as unknown as Reflector;
  return new ApiKeyGuard(configService, reflector);
}

describe('ApiKeyGuard fails closed (Spec 10002)', () => {
  it('enabled=true, apiKeys=[]: a standard route throws ServiceUnavailableException', () => {
    const guard = makeGuard({ 'auth.enabled': true, 'auth.apiKeys': [] });
    expect(() => guard.canActivate(makeContext())).toThrow(ServiceUnavailableException);
    expect(() => guard.canActivate(makeContext())).toThrow(
      'API key auth is enabled but no API_KEYS are configured',
    );
  });

  it('enabled=true, apiKeys=[]: a @ProbeRoute() handler still returns true', () => {
    const guard = makeGuard({ 'auth.enabled': true, 'auth.apiKeys': [] }, true);
    expect(guard.canActivate(makeContext())).toBe(true);
  });

  it('enabled=false, apiKeys=[] and enabled=false, apiKeys=["k"]: returns true without a key', () => {
    expect(makeGuard({ 'auth.enabled': false, 'auth.apiKeys': [] }).canActivate(makeContext())).toBe(true);
    expect(makeGuard({ 'auth.enabled': false, 'auth.apiKeys': ['k'] }).canActivate(makeContext())).toBe(true);
  });

  it('enabled=true, apiKeys=["k"]: no key throws "Missing API Key"; "k" passes; "x" throws "Invalid API Key"', () => {
    const guard = makeGuard({ 'auth.enabled': true, 'auth.apiKeys': ['k'] });
    expect(() => guard.canActivate(makeContext())).toThrow(new ForbiddenException('Missing API Key'));
    expect(guard.canActivate(makeContext({ 'x-api-key': 'k' }))).toBe(true);
    expect(() => guard.canActivate(makeContext({ 'x-api-key': 'x' }))).toThrow(
      new ForbiddenException('Invalid API Key'),
    );
  });

  it('a key of a different length is refused without a RangeError', () => {
    const guard = makeGuard({ 'auth.enabled': true, 'auth.apiKeys': ['k'] });
    expect(() => guard.canActivate(makeContext({ 'x-api-key': 'a-much-longer-key' }))).toThrow(
      ForbiddenException,
    );
  });

  it('authBootLine(true, 0).level is "error"; authBootLine(false, 0).level is "log"', () => {
    expect(authBootLine(true, 0).level).toBe('error');
    expect(authBootLine(false, 0, false).level).toBe('log');
    expect(authBootLine(true, 2)).toEqual({ level: 'log', message: '🔑 API key auth: ENABLED (2 keys)' });
    expect(authBootLine(false, 0, true).level).toBe('warn');
    expect(authBootLine(true, 0, true).level).toBe('error');
  });
});
