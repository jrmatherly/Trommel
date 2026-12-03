import 'reflect-metadata';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as https from 'https';
import type { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { rootCertificates } from 'tls';

import { HttpClient } from '../src/http/http-client';
import { getGuardedAgents, resetGuardedAgents } from '../src/http/crawl/egress-guard';

// Throwaway test fixtures: two CAs and a loopback server certificate signed by
// the first, generated per run in a temp directory and never committed.
let dir: string;
let caPath: string;
let otherCaPath: string;
let server: https.Server;
let port: number;

function openssl(...args: string[]): void {
  execFileSync('openssl', args, { cwd: dir, stdio: 'ignore' });
}

function makeCa(name: string): void {
  openssl('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '1',
    '-keyout', `${name}.key`, '-out', `${name}.pem`, '-subj', `/CN=${name}`,
    '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign');
}

function caOf(agent: unknown): string[] {
  return (agent as { options: { ca?: string[] } }).options.ca ?? [];
}

function rejectsUnauthorized(agent: unknown): boolean {
  return (agent as { options: { rejectUnauthorized?: boolean } }).options.rejectUnauthorized !== false;
}

function handshake(agent: https.Agent): Promise<string> {
  return new Promise((resolve) => {
    https
      .get({ host: '127.0.0.1', port, path: '/', agent }, (res) => {
        res.resume();
        res.on('end', () => resolve(`ok ${res.statusCode}`));
      })
      .on('error', (err: NodeJS.ErrnoException) => resolve(`error ${err.code}`));
  });
}

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-cert-spec-'));
  makeCa('ca');
  makeCa('other-ca');
  openssl('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '1',
    '-CA', 'ca.pem', '-CAkey', 'ca.key', '-keyout', 'server.key', '-out', 'server.pem', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1', '-addext', 'basicConstraints=CA:FALSE');
  caPath = path.join(dir, 'ca.pem');
  otherCaPath = path.join(dir, 'other-ca.pem');
  server = https.createServer(
    { key: fs.readFileSync(path.join(dir, 'server.key')), cert: fs.readFileSync(path.join(dir, 'server.pem')) },
    (_req, res) => res.end('hi'),
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  jest.restoreAllMocks();
  resetGuardedAgents();
});

describe('caCert (SEC-4)', () => {
  it('throws "caCert: cannot read" for a missing file', () => {
    const missing = path.join(dir, 'missing.pem');
    expect(() => new HttpClient({ caCert: missing })).toThrow(`caCert: cannot read ${missing}`);
  });

  it('builds an agent that verifies the peer and whose ca contains the PEM and the bundled roots', async () => {
    const pem = fs.readFileSync(caPath, 'utf8');
    const agent = new HttpClient({ caCert: caPath }).getAxiosInstance().defaults.httpsAgent as https.Agent;

    expect(rejectsUnauthorized(agent)).toBe(true);
    expect(caOf(agent)).toContain(pem);
    expect(caOf(agent)).toEqual(expect.arrayContaining([...rootCertificates]));
    expect(await handshake(agent)).toBe('ok 200');

    const wrongCa = new HttpClient({ caCert: otherCaPath }).getAxiosInstance().defaults.httpsAgent as https.Agent;
    expect(await handshake(wrongCa)).toBe('error UNABLE_TO_VERIFY_LEAF_SIGNATURE');
  });

  it('reads one path once across two clients', () => {
    const fresh = path.join(dir, 'fresh-ca.pem');
    fs.copyFileSync(caPath, fresh);
    // The module object itself: this file's namespace import is a copy, so a spy on it sees nothing.
    const read = jest.spyOn(require('fs') as typeof fs, 'readFileSync');

    new HttpClient({ caCert: fresh });
    new HttpClient({ caCert: fresh });

    expect(read.mock.calls.filter(([file]) => file === fresh)).toHaveLength(1);
  });

  it('new HttpClient({}) has no default https agent', () => {
    expect(new HttpClient({}).getAxiosInstance().defaults.httpsAgent).toBeUndefined();
  });

  it('getGuardedAgents returns different agents for different ca values, each verifying the peer', async () => {
    const pem = fs.readFileSync(caPath, 'utf8');
    const otherPem = fs.readFileSync(otherCaPath, 'utf8');
    const a = getGuardedAgents({ insecureTls: false, ca: pem });
    const b = getGuardedAgents({ insecureTls: false, ca: otherPem });

    expect(getGuardedAgents({ insecureTls: false, ca: pem })).toBe(a);
    expect(a).not.toBe(b);
    expect(a).not.toBe(getGuardedAgents({ insecureTls: false }));
    for (const [agents, own] of [[a, pem], [b, otherPem]] as const) {
      expect(rejectsUnauthorized(agents.httpsAgent)).toBe(true);
      expect(caOf(agents.httpsAgent)).toContain(own);
      expect(caOf(agents.httpsAgent)).toEqual(expect.arrayContaining([...rootCertificates]));
    }
    const open = getGuardedAgents({ insecureTls: false, ca: pem, guard: false });
    expect(await handshake(open.httpsAgent)).toBe('ok 200');
  });
});
