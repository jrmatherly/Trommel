import { createHash, timingSafeEqual } from 'crypto';
import { isIP } from 'net';
import type { RequestHandler, Response } from 'express';

export class McpHttpConfigError extends Error {
  override name = 'McpHttpConfigError';
}

const DEFAULT_ALLOWED_HOSTS = 'localhost,127.0.0.1,[::1]';

function list(value: string | undefined): string[] {
  return (value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '::1' || (isIP(host) === 4 && /^127\./.test(host));
}

function hostName(header: string | undefined): string | undefined {
  try {
    return header ? new URL(`http://${header}`).hostname.toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}

const digest = (s: string) => createHash('sha256').update(s).digest();

function deny(res: Response, status: number, message: string): void {
  if (status === 401) res.setHeader('WWW-Authenticate', 'Bearer');
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message }, id: null }));
}

/** Guard for `/mcp` in HTTP mode: Host and Origin allow-lists, then a bearer token. */
export function loadMcpHttpGuard(env: NodeJS.ProcessEnv): { host: string; middleware: RequestHandler } {
  // `listen` takes an IPv6 address without brackets.
  const host = (env.MCP_HTTP_HOST?.trim() || '127.0.0.1').replace(/^\[(.*)\]$/, '$1');
  const token = env.MCP_HTTP_TOKEN?.trim() || undefined;
  if (!token && !isLoopback(host)) {
    throw new McpHttpConfigError(
      `MCP_HTTP_HOST=${host} is not a loopback address, so MCP_HTTP_TOKEN must be set.`,
    );
  }
  if (!token) {
    console.error(`MCP HTTP mode has no MCP_HTTP_TOKEN; /mcp is open to any local process on ${host}.`);
  }
  const allowedHosts = new Set(list(env.MCP_ALLOWED_HOSTS || DEFAULT_ALLOWED_HOSTS).map((h) => h.toLowerCase()));
  const allowedOrigins = new Set(list(env.MCP_ALLOWED_ORIGINS));
  const tokenDigest = token ? digest(token) : undefined;

  const middleware: RequestHandler = (req, res, next) => {
    const name = hostName(req.headers.host);
    if (!name || !allowedHosts.has(name)) return deny(res, 403, 'Host not allowed.');
    const origin = req.headers.origin;
    if (origin !== undefined && !allowedOrigins.has(origin)) return deny(res, 403, 'Origin not allowed.');
    if (tokenDigest) {
      const auth = req.headers.authorization ?? '';
      const given = /^bearer /i.test(auth) ? auth.slice(7) : undefined;
      if (given === undefined || !timingSafeEqual(digest(given), tokenDigest)) {
        return deny(res, 401, 'Missing or invalid bearer token.');
      }
    }
    next();
  };
  return { host, middleware };
}
