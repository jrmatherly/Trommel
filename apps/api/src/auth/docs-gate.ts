import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RequestHandler } from 'express';
import { keyListIncludes } from './auth-state';
import { requireSingleKey } from './request-key';

/**
 * One spelling per path: empty segments dropped, case folded. Swagger, Scalar and Apollo each
 * normalise a configured path their own way, but every URL they serve for it has this form.
 */
function canon(path: string): string {
  return `/${path.split('/').filter(Boolean).join('/').toLowerCase()}`;
}

/**
 * With API key auth on, the docs answer as a guarded route does: 503 with no keys
 * configured, 403 without a valid key. `EVER_JOBS_PUBLIC_DOCS=true` reopens them.
 * The docs are Swagger (its UI and assets, `-json`, `-yaml`), Scalar and GraphQL, whose
 * introspection and landing page answer before any resolver guard runs. Mounted on every
 * request, it decides from the canonical request path alone.
 */
export function docsGate(
  config: ConfigService,
  env: Readonly<Record<string, string | undefined>> = process.env,
): RequestHandler {
  const keys = config.get<string[]>('auth.apiKeys', []);
  const isPublic = /^(true|1|yes|on)$/i.test(env.EVER_JOBS_PUBLIC_DOCS ?? '');
  if (!config.get<boolean>('auth.enabled', false) || isPublic) return (_req, _res, next) => next();

  const configured = {
    SWAGGER_PATH: config.get<string>('swagger.path', 'swg'),
    SCALAR_PATH: config.get<string>('scalar.path', 'docs'),
    GRAPHQL_PATH: config.get<string>('graphql.path', 'graphql'),
  };
  for (const [name, value] of Object.entries(configured)) {
    // A base of `/` would gate every route, the probes included, and gating `/` alone leaves
    // Swagger's `/swagger-ui-init.js`, which embeds the whole document, open.
    if (canon(value) === '/') {
      throw new Error(`${name}="${value}": its canonical form is "/", which cannot be gated. Give the docs their own path.`);
    }
  }
  const swagger = canon(configured.SWAGGER_PATH);
  const bases = [swagger, canon(configured.SCALAR_PATH), canon(configured.GRAPHQL_PATH)];
  const exact = new Set([...bases, `${swagger}-json`, `${swagger}-yaml`]);
  const isDocs = (path: string): boolean => {
    const p = canon(path);
    return exact.has(p) || bases.some((b) => p.startsWith(`${b}/`));
  };

  return (req, res, next) => {
    if (!isDocs(req.path)) return next();
    if (keys.length === 0) {
      const err = new ServiceUnavailableException('API key auth is enabled but no API_KEYS are configured');
      res.status(err.getStatus()).json(err.getResponse());
      return;
    }
    let key: string | undefined;
    try {
      key = requireSingleKey(config, req);
    } catch (err) {
      if (!(err instanceof BadRequestException)) throw err;
      res.status(err.getStatus()).json(err.getResponse());
      return;
    }
    if (!keyListIncludes(keys, key)) {
      const err = new ForbiddenException(key ? 'Invalid API Key' : 'Missing API Key');
      res.status(err.getStatus()).json(err.getResponse());
      return;
    }
    next();
  };
}
