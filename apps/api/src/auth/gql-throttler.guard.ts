import { createHash } from 'crypto';
import { ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  normalizeIp,
  ThrottlerGuard,
  ThrottlerModuleOptions,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { Request } from 'express';
import { keyListIncludes } from './auth-state';
import { getRequestFromContext } from './context-request';
import { resolveRequestKey } from './request-key';

/**
 * `ThrottlerGuard` that also works for GraphQL resolvers.
 *
 * The stock guard reads the request through `switchToHttp()`, which is
 * undefined inside a resolver, so every GraphQL query would throw a
 * `TypeError` once rate limiting is enabled. For GraphQL we take the request
 * from the GraphQL context instead and the response from `req.res`. REST
 * behaviour is unchanged.
 *
 * Tracking (T-2521): with API key auth on (`auth.enabled`), a request that
 * carries a key listed in `auth.apiKeys`, in the key header or as
 * `Authorization: Bearer` (`request-key.ts`), is counted per key
 * (`key:<sha256 of the key>`, never the raw key), so callers behind one
 * reverse proxy do not share a bucket. Every other request, including one with
 * a missing or unknown key or with both headers, is counted per client IP
 * (`req.ip`, an IPv6 address by its /64 as the stock tracker does; see
 * `TRUST_PROXY`), so rotating made-up keys or addresses buys no extra budget.
 */
@Injectable()
export class GqlThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly config: ConfigService,
  ) {
    super(options, storageService, reflector);
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    if (this.config.get<boolean>('auth.enabled', false)) {
      const apiKeys = this.config.get<string[]>('auth.apiKeys', []);
      const key = resolveRequestKey(this.config, req as Request);
      if (key.kind === 'key' && keyListIncludes(apiKeys, key.value)) {
        return `key:${createHash('sha256').update(key.value).digest('hex')}`;
      }
    }
    return normalizeIp(req.ip, this.ipv6SubnetPrefix);
  }

  protected getRequestResponse(context: ExecutionContext): {
    req: Record<string, any>;
    res: Record<string, any>;
  } {
    if (context.getType<string>() !== 'graphql') {
      return super.getRequestResponse(context);
    }
    const req = (getRequestFromContext(context) ?? {}) as Record<string, any>;
    // The throttler only calls `res.header(...)`; fall back to a no-op if the
    // GraphQL context does not carry a response object.
    const res = (req.res ?? { header: () => undefined }) as Record<string, any>;
    return { req, res };
  }
}
