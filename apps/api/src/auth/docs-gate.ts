import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RequestHandler } from 'express';
import { readApiKey } from './api-key.guard';
import { keyListIncludes } from './auth-state';

/**
 * The paths that describe the API: Swagger (its UI, assets and the `-json` and `-yaml`
 * documents, which a mount at the UI path does not cover), Scalar, and GraphQL, whose
 * introspection and landing page answer before any resolver guard runs.
 */
export function docsPaths(config: ConfigService): string[] {
  // A configured path with leading slashes is served under more than one spelling: Scalar at
  // `/${path}`, Nest GraphQL with one slash dropped, Swagger's documents with all of them dropped.
  const spellings = (path: string): string[] => [
    `/${path}`,
    `/${path.replace(/^\//, '')}`,
    `/${path.replace(/^\/+/, '')}`,
  ];
  const swagger = config.get<string>('swagger.path', 'swg');
  return [
    ...spellings(swagger),
    ...spellings(`${swagger}-json`),
    ...spellings(`${swagger}-yaml`),
    ...spellings(config.get<string>('scalar.path', 'docs')),
    ...spellings(config.get<string>('graphql.path', 'graphql')),
  ];
}

/**
 * With API key auth on, the docs answer as a guarded route does: 503 with no keys
 * configured, 403 without a valid key. `EVER_JOBS_PUBLIC_DOCS=true` reopens them.
 */
export function docsGate(
  config: ConfigService,
  env: Readonly<Record<string, string | undefined>> = process.env,
): RequestHandler {
  const keys = config.get<string[]>('auth.apiKeys', []);
  const isPublic = /^(true|1|yes|on)$/i.test(env.EVER_JOBS_PUBLIC_DOCS ?? '');
  if (!config.get<boolean>('auth.enabled', false) || isPublic) return (_req, _res, next) => next();
  return (req, res, next) => {
    if (keys.length === 0) {
      const err = new ServiceUnavailableException('API key auth is enabled but no API_KEYS are configured');
      res.status(err.getStatus()).json(err.getResponse());
      return;
    }
    const key = readApiKey(config, req);
    if (!keyListIncludes(keys, key)) {
      const err = new ForbiddenException(key ? 'Invalid API Key' : 'Missing API Key');
      res.status(err.getStatus()).json(err.getResponse());
      return;
    }
    next();
  };
}
