/**
 * greenhouse-identity-snapshot.ts — Spec 10067 §2.2
 *
 * Records the board URL each hand-rolled Greenhouse company plugin requests
 * and `{ id, site, jobUrl }` for every job it returns on its own JSON fixture, so the codemod that turns
 * them into delegating plugins (Spec 10067 §2.3) can prove no job identity
 * changed. A plugin is in scope when its service names `api.greenhouse.io`,
 * calls no `getScraper(`, and is not stratolaunch (Spec 10067 §3).
 *
 * Usage (via ts-node):
 *   ts-node --project tsconfig.base.json -r tsconfig-paths/register scripts/greenhouse-identity-snapshot.ts [--check]
 * Without `--check` it writes `scripts/seeds/greenhouse-identity-snapshot.json`.
 * With `--check` it runs the committed file's plugins, compares, and writes nothing.
 * Either exits non-zero, naming the plugin, when a plugin has no fixture,
 * makes other than one request, returns no job, or returns a job without an `id`.
 */
import * as fs from 'fs';
import * as path from 'path';

import { Logger } from '@nestjs/common';
import { HttpClient } from '@ever-jobs/common';
import { Site } from '@ever-jobs/models';
import { PluginRegistry } from '@ever-jobs/plugin';
import { GreenhouseService } from '@ever-jobs/source-ats-greenhouse';

export interface IdentityRow {
  id: string;
  site: string;
  jobUrl: string;
}

/** The one board URL the plugin requested, and its jobs' identities. */
export interface PluginIdentity {
  url: string;
  rows: IdentityRow[];
}

export type IdentitySnapshot = Record<string, PluginIdentity>;

const ROOT = path.resolve(__dirname, '..');
const PLUGINS_DIR = path.join(ROOT, 'packages', 'plugins');
export const SNAPSHOT_PATH = path.join(ROOT, 'scripts', 'seeds', 'greenhouse-identity-snapshot.json');
const EXCLUDED = new Set(['source-company-stratolaunch']);

function serviceFileOf(pluginDir: string): string | null {
  const src = path.join(pluginDir, 'src');
  if (!fs.existsSync(src)) return null;
  const files = fs.readdirSync(src).filter((f) => f.endsWith('.service.ts'));
  return files.length === 1 ? path.join(src, files[0]) : null;
}

/** The hand-rolled Greenhouse company plugins, by package key, sorted. Run before the rewrite only. */
export function handRolledGreenhousePlugins(): string[] {
  return fs
    .readdirSync(PLUGINS_DIR)
    .filter((key) => key.startsWith('source-company-') && !EXCLUDED.has(key))
    .filter((key) => {
      const file = serviceFileOf(path.join(PLUGINS_DIR, key));
      if (!file) return false;
      const source = fs.readFileSync(file, 'utf8');
      return source.includes('api.greenhouse.io') && !source.includes('getScraper(');
    })
    .sort();
}

/** The plugin's one fixture whose top level holds a `jobs` array. */
function boardFixtureOf(key: string): unknown {
  const dir = path.join(PLUGINS_DIR, key, '__tests__', 'fixtures');
  const found = fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as unknown)
        .filter((body) => Array.isArray((body as { jobs?: unknown })?.jobs))
    : [];
  if (found.length !== 1) {
    throw new Error(`${key}: expected one fixture with a top-level "jobs" array, found ${found.length}`);
  }
  return found[0];
}

type ScraperClass = new (registry?: PluginRegistry) => {
  scrape(input: unknown): Promise<{ jobs: IdentityRow[] }>;
};

function serviceClassOf(key: string): ScraperClass {
  const file = serviceFileOf(path.join(PLUGINS_DIR, key));
  if (!file) throw new Error(`${key}: no single *.service.ts`);
  const exported = require(file) as Record<string, unknown>;
  const classes = Object.values(exported).filter(
    (v): v is ScraperClass =>
      typeof v === 'function' && typeof (v as { prototype?: { scrape?: unknown } }).prototype?.scrape === 'function',
  );
  if (classes.length !== 1) throw new Error(`${key}: expected one exported scraper class, found ${classes.length}`);
  return classes[0];
}

/**
 * Run `run` with `HttpClient.prototype.get` answering from `respond` and the
 * Greenhouse Harvest key unset (with it the shared plugin would call Harvest,
 * `greenhouse.service.ts`). Returns the result and every URL requested.
 */
export async function withStubbedGet<T>(
  respond: (url: string) => unknown,
  run: () => Promise<T>,
): Promise<{ result: T; urls: string[] }> {
  const urls: string[] = [];
  const original = HttpClient.prototype.get;
  const savedKey = process.env.GREENHOUSE_API_KEY;
  delete process.env.GREENHOUSE_API_KEY;
  HttpClient.prototype.get = (async (url: string) => {
    urls.push(url);
    return { data: respond(url) };
  }) as unknown as typeof original;
  try {
    return { result: await run(), urls };
  } finally {
    HttpClient.prototype.get = original;
    if (savedKey !== undefined) process.env.GREENHOUSE_API_KEY = savedKey;
  }
}

/** Answer a request from recorded responses keyed by URL without query, as the generated specs' `serve` does. */
export function respondFrom(responses: Record<string, unknown>): (url: string) => unknown {
  return (url) => {
    const key = url.split('?')[0];
    if (!Object.prototype.hasOwnProperty.call(responses, key)) throw new Error(`no recorded response for ${url}`);
    return JSON.parse(JSON.stringify(responses[key])) as unknown;
  };
}

/** A registry holding the real shared Greenhouse plugin, as the generated specs build it. */
export function greenhouseRegistry(): PluginRegistry {
  const registry = new PluginRegistry();
  registry.register({ site: Site.GREENHOUSE, name: 'Greenhouse', category: 'ats', isAts: true }, new GreenhouseService());
  return registry;
}

/**
 * Run the plugin's current service on its fixture through a stubbed HttpClient.
 * Two layouts: a hand-rolled service on its `{ jobs }` fixture, constructed with
 * no argument; and a delegating service (Spec 10067 §2.3) on `<key>-boards.json`,
 * answered by URL from `responses`, constructed with a registry holding the real
 * shared plugin. The URL is recorded so a rewrite that asks for the wrong board
 * fails even though `id` and `jobUrl` never depend on the slug.
 */
export async function identityOf(key: string): Promise<PluginIdentity> {
  const Service = serviceClassOf(key);
  const source = fs.readFileSync(serviceFileOf(path.join(PLUGINS_DIR, key))!, 'utf8');
  let respond: (url: string) => unknown;
  let service: InstanceType<ScraperClass>;
  if (source.includes('getScraper(')) {
    const boards = path.join(PLUGINS_DIR, key, '__tests__', 'fixtures', `${key.replace(/^source-company-/, '')}-boards.json`);
    const fixture = JSON.parse(fs.readFileSync(boards, 'utf8')) as { responses: Record<string, unknown> };
    respond = respondFrom(fixture.responses);
    service = new Service(greenhouseRegistry());
  } else {
    const body = boardFixtureOf(key);
    respond = () => JSON.parse(JSON.stringify(body)) as unknown;
    service = new Service();
  }
  const { result, urls } = await withStubbedGet(respond, () => service.scrape({ resultsWanted: 1000 }));
  if (urls.length !== 1) throw new Error(`${key}: made ${urls.length} requests, expected 1`);
  const rows = result.jobs.map((j) => ({ id: j.id, site: j.site, jobUrl: j.jobUrl }));
  if (rows.length === 0) throw new Error(`${key}: returned no job`);
  if (rows.some((r) => !r.id)) throw new Error(`${key}: returned a job without an id`);
  rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { url: urls[0], rows };
}

export async function buildSnapshot(keys: string[]): Promise<IdentitySnapshot> {
  const snapshot: IdentitySnapshot = {};
  for (const key of [...keys].sort()) snapshot[key] = await identityOf(key);
  return snapshot;
}

async function main(): Promise<void> {
  Logger.overrideLogger(false);
  const check = process.argv.includes('--check');
  const committed = check ? fs.readFileSync(SNAPSHOT_PATH, 'utf8') : '';
  // After the rewrite no plugin is hand-rolled, so --check runs the committed keys.
  const keys = check ? Object.keys(JSON.parse(committed) as IdentitySnapshot) : handRolledGreenhousePlugins();
  const snapshot = await buildSnapshot(keys);
  const text = `${JSON.stringify(snapshot, null, 2)}\n`;
  const rows = Object.values(snapshot).reduce((n, p) => n + p.rows.length, 0);
  if (check) {
    if (committed !== text) {
      process.stderr.write('greenhouse identity snapshot differs from the committed file\n');
      process.exit(1);
    }
    process.stdout.write(`snapshot matches: ${keys.length} plugins, ${rows} jobs\n`);
    return;
  }
  // After the rewrite no plugin is hand-rolled; an empty write would erase the baseline.
  if (keys.length === 0) throw new Error('no hand-rolled Greenhouse plugin found; refusing to overwrite the snapshot');
  fs.writeFileSync(SNAPSHOT_PATH, text);
  process.stdout.write(`wrote ${path.relative(ROOT, SNAPSHOT_PATH)}: ${keys.length} plugins, ${rows} jobs\n`);
}

if (require.main === module) {
  main().catch((err: Error) => {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  });
}
