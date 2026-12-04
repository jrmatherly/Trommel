import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';

export type RequestKey =
  | { kind: 'none' }
  | { kind: 'key'; value: string }
  | { kind: 'conflict' };

const BEARER = /^Bearer(?:\s+(.*))?$/i;

function keyHeaderName(config: ConfigService): string {
  return config.get<string>('auth.headerName', 'x-api-key').toLowerCase();
}

/**
 * The key a request carries in the key header (`API_KEY_HEADER_NAME`) or as
 * `Authorization: Bearer` (Spec 10005 §4.2). The only reader of either header
 * for a key. Never throws.
 */
export function resolveRequestKey(config: ConfigService, request: Request | undefined): RequestKey {
  const headers = request?.headers;
  const header = headers?.[keyHeaderName(config)];
  // An empty key header counts as absent, as it always has. A non-string value (Node joins a
  // repeated header, so only a hand-built request has one) passes on for keyListIncludes to refuse.
  const fromHeader = header === undefined || header === '' ? undefined : (header as string);
  const auth = headers?.authorization;
  // Any other scheme is not a key. An empty Bearer token is a key that matches nothing.
  const bearer = typeof auth === 'string' ? BEARER.exec(auth.trim()) : null;
  const fromBearer = bearer ? (bearer[1] ?? '').trim() : undefined;

  if (fromHeader !== undefined && fromBearer !== undefined) return { kind: 'conflict' };
  const value = fromHeader ?? fromBearer;
  return value === undefined ? { kind: 'none' } : { kind: 'key', value };
}

/** The key, `undefined` for none, or a 400 for both headers. For callers that require a key. */
export function requireSingleKey(config: ConfigService, request: Request | undefined): string | undefined {
  const key = resolveRequestKey(config, request);
  if (key.kind === 'conflict') {
    throw new BadRequestException(
      `Send the API key in the ${keyHeaderName(config)} header or as Authorization: Bearer, not both`,
    );
  }
  return key.kind === 'key' ? key.value : undefined;
}
