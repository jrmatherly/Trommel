import type { RequestHandler } from 'express';
import { checkApiReady } from './tools';

/**
 * `GET /ready`: 200 when the API answers its health route, 503 with the cause otherwise
 * (Spec 10005 §4.3). The body never carries a URL, key or token: the reason is one of a
 * fixed set of words. Its own file because importing `index.ts` starts the server.
 */
export function readyHandler(check: typeof checkApiReady = checkApiReady): RequestHandler {
  return async (_req, res) => {
    const result = await check().catch(() => ({ ready: false as const, reason: 'unreachable' }));
    res.statusCode = result.ready ? 200 : 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(result.ready ? { status: 'ready' } : { status: 'not ready', reason: result.reason }));
  };
}
