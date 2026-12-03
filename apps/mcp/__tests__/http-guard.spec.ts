import type { IncomingMessage, ServerResponse } from 'http';
import type { Request, Response } from 'express';
import request from 'supertest';

import { loadMcpHttpGuard, McpHttpConfigError } from '../src/http-guard';

// Plain Node handler: this workspace's nested express 4 cannot load under jest (its lockfile entry lacks array-flatten).
function appFor(env: NodeJS.ProcessEnv) {
  const { middleware } = loadMcpHttpGuard(env);
  return (req: IncomingMessage, res: ServerResponse) =>
    middleware(req as Request, res as Response, () => {
      res.statusCode = 200;
      res.end('ok');
    });
}

describe('loadMcpHttpGuard', () => {
  it('throws McpHttpConfigError for MCP_HTTP_HOST=0.0.0.0 with no token', () => {
    expect(() => loadMcpHttpGuard({ MCP_HTTP_HOST: '0.0.0.0' })).toThrow(McpHttpConfigError);
  });

  it('loads with no token on the default host 127.0.0.1 and lets a request through', async () => {
    const warn = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const guard = loadMcpHttpGuard({});
    expect(guard.host).toBe('127.0.0.1');
    expect(warn).toHaveBeenCalledTimes(1);
    const app = appFor({});
    warn.mockRestore();
    await request(app).post('/mcp').set('Host', 'localhost:3002').expect(200);
  });

  it('answers 401 with WWW-Authenticate: Bearer when the token is missing or wrong, 200 when right', async () => {
    const app = appFor({ MCP_HTTP_TOKEN: 't' });
    const missing = await request(app).post('/mcp').set('Host', '127.0.0.1:3002');
    expect(missing.status).toBe(401);
    expect(missing.headers['www-authenticate']).toBe('Bearer');
    const wrong = await request(app).post('/mcp').set('Host', '127.0.0.1').set('Authorization', 'Bearer x');
    expect(wrong.status).toBe(401);
    expect(wrong.headers['www-authenticate']).toBe('Bearer');
    await request(app).post('/mcp').set('Host', '127.0.0.1').set('Authorization', 'Bearer t').expect(200);
  });

  it('reads the Bearer scheme case-insensitively (RFC 7235)', async () => {
    const app = appFor({ MCP_HTTP_TOKEN: 't' });
    for (const scheme of ['bearer', 'BEARER', 'BeArEr']) {
      await request(app).post('/mcp').set('Host', 'localhost').set('Authorization', `${scheme} t`).expect(200);
    }
    await request(app).post('/mcp').set('Host', 'localhost').set('Authorization', 'bearer x').expect(401);
  });

  it('throws for a host name that only starts with "127." and has no token', () => {
    expect(() => loadMcpHttpGuard({ MCP_HTTP_HOST: '127.attacker.example.com' })).toThrow(McpHttpConfigError);
    expect(() => loadMcpHttpGuard({ MCP_HTTP_HOST: '127.0.0.1.example.com' })).toThrow(McpHttpConfigError);
  });

  it('accepts ::1 with or without brackets as loopback and binds the unbracketed address', () => {
    const warn = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(loadMcpHttpGuard({ MCP_HTTP_HOST: '[::1]' }).host).toBe('::1');
    expect(loadMcpHttpGuard({ MCP_HTTP_HOST: '::1' }).host).toBe('::1');
    expect(loadMcpHttpGuard({ MCP_HTTP_HOST: '127.0.0.2' }).host).toBe('127.0.0.2');
    warn.mockRestore();
  });

  it('answers 403 for Host: evil.example even with the right token', async () => {
    await request(appFor({ MCP_HTTP_TOKEN: 't' }))
      .post('/mcp')
      .set('Host', 'evil.example')
      .set('Authorization', 'Bearer t')
      .expect(403);
  });

  it('answers 403 for Origin: https://evil.example even with the right token', async () => {
    await request(appFor({ MCP_HTTP_TOKEN: 't' }))
      .post('/mcp')
      .set('Host', 'localhost')
      .set('Origin', 'https://evil.example')
      .set('Authorization', 'Bearer t')
      .expect(403);
  });

  it('answers 200 for an Origin in MCP_ALLOWED_ORIGINS, and for no Origin header', async () => {
    const app = appFor({ MCP_HTTP_TOKEN: 't', MCP_ALLOWED_ORIGINS: 'https://app.example' });
    await request(app)
      .post('/mcp')
      .set('Host', 'localhost')
      .set('Origin', 'https://app.example')
      .set('Authorization', 'Bearer t')
      .expect(200);
    await request(app).post('/mcp').set('Host', 'localhost').set('Authorization', 'Bearer t').expect(200);
  });

  it('accepts Host: my-svc:3002 once MCP_ALLOWED_HOSTS lists my-svc', async () => {
    const env = { MCP_HTTP_TOKEN: 't', MCP_HTTP_HOST: '0.0.0.0' };
    await request(appFor(env)).post('/mcp').set('Host', 'my-svc:3002').set('Authorization', 'Bearer t').expect(403);
    await request(appFor({ ...env, MCP_ALLOWED_HOSTS: 'my-svc' }))
      .post('/mcp')
      .set('Host', 'my-svc:3002')
      .set('Authorization', 'Bearer t')
      .expect(200);
  });
});
