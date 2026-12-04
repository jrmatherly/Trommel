import type { IncomingMessage, ServerResponse } from 'http';
import type { Request, Response } from 'express';
import axios from 'axios';
import request from 'supertest';

import { readyHandler } from '../src/ready';
import { checkApiReady } from '../src/tools';

jest.mock('axios', () => ({
  __esModule: true,
  default: { create: jest.fn() },
}));

/** Spec 10005 §4.3: `GET /ready` reflects the API, is bounded at 5 s and prints no credential. */

const createMock = axios.create as unknown as jest.Mock;

function mockGet(impl: () => Promise<unknown>) {
  const get = jest.fn((..._args: unknown[]) => impl());
  createMock.mockReturnValue({ get });
  return get;
}

describe('checkApiReady', () => {
  it('is ready when the API health route answers 200, asked with a 5 s bound', async () => {
    const get = mockGet(async () => ({ status: 200 }));
    await expect(checkApiReady()).resolves.toEqual({ ready: true });
    expect(get).toHaveBeenCalledWith('/health', expect.objectContaining({ timeout: 5000 }));
    // Without this a 503 would reject and lose its status.
    expect((get.mock.calls[0][1] as { validateStatus(s: number): boolean }).validateStatus(503)).toBe(true);
  });

  it('names the status when the API answers anything else', async () => {
    mockGet(async () => ({ status: 503 }));
    await expect(checkApiReady()).resolves.toEqual({ ready: false, reason: 'status 503' });
  });

  it.each([
    ['ECONNABORTED', 'timeout'],
    ['ETIMEDOUT', 'timeout'],
    ['ECONNREFUSED', 'unreachable'],
    ['ENOTFOUND', 'unreachable'],
    [undefined, 'unreachable'],
  ])('maps a failure with code %s to %s', async (code, reason) => {
    mockGet(async () => {
      throw Object.assign(new Error('connect to https://user:s3cret-pass@api.example.com failed'), { code });
    });
    await expect(checkApiReady()).resolves.toEqual({ ready: false, reason });
  });
});

describe('readyHandler', () => {
  // Plain Node handler, as in http-guard.spec.ts: express cannot load under jest here.
  const appFor = (check: Parameters<typeof readyHandler>[0]) => (req: IncomingMessage, res: ServerResponse) =>
    readyHandler(check)(req as Request, res as Response, () => undefined);

  it('answers 200 when the check is ready', async () => {
    const res = await request(appFor(async () => ({ ready: true }))).get('/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ready' });
  });

  it('answers 503 with the reason, and no part of the token, when it is not', async () => {
    const saved = process.env.MCP_HTTP_TOKEN;
    process.env.MCP_HTTP_TOKEN = 'made-up-token-0123456789';
    try {
      const res = await request(appFor(async () => ({ ready: false, reason: 'unreachable' }))).get('/ready');
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ status: 'not ready', reason: 'unreachable' });
      expect(res.text).not.toContain('made-up-token');
    } finally {
      if (saved === undefined) delete process.env.MCP_HTTP_TOKEN;
      else process.env.MCP_HTTP_TOKEN = saved;
    }
  });

  it('answers 503 when the check itself throws', async () => {
    const res = await request(
      appFor(async () => {
        throw new Error('boom https://user:s3cret-pass@api.example.com');
      }),
    ).get('/ready');
    expect(res.status).toBe(503);
    expect(res.text).not.toContain('s3cret');
  });
});
