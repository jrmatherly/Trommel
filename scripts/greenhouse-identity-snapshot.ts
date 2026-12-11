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
 * With `--check` it compares with that file and writes nothing.
 * Either exits non-zero, naming the plugin, when a plugin has no fixture,
 * makes other than one request, returns no job, or returns a job without an `id`.
 */
import * as fs from 'fs';
import * as path from 'path';

import { Logger } from '@nestjs/common';
import { HttpClient } from '@ever-jobs/common';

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

/** The hand-rolled Greenhouse company plugins, by package key, sorted. */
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

function serviceClassOf(key: string): new () => { scrape(input: unknown): Promise<{ jobs: IdentityRow[] }> } {
  const file = serviceFileOf(path.join(PLUGINS_DIR, key));
  if (!file) throw new Error(`${key}: no single *.service.ts`);
  const exported = require(file) as Record<string, unknown>;
  const classes = Object.values(exported).filter(
    (v): v is new () => { scrape(input: unknown): Promise<{ jobs: IdentityRow[] }> } =>
      typeof v === 'function' && typeof (v as { prototype?: { scrape?: unknown } }).prototype?.scrape === 'function',
  );
  if (classes.length !== 1) throw new Error(`${key}: expected one exported scraper class, found ${classes.length}`);
  return classes[0];
}

/**
 * Run the plugin's current service on its fixture through a stubbed HttpClient.
 * The URL is recorded so a rewrite that asks for the wrong board fails even
 * though `id` and `jobUrl` never depend on the slug.
 */
export async function identityOf(key: string): Promise<PluginIdentity> {
  const body = boardFixtureOf(key);
  const Service = serviceClassOf(key);
  const urls: string[] = [];
  const original = HttpClient.prototype.get;
  HttpClient.prototype.get = (async (url: string) => {
    urls.push(url);
    return { data: JSON.parse(JSON.stringify(body)) };
  }) as unknown as typeof original;
  try {
    const result = await new Service().scrape({ resultsWanted: 1000 });
    if (urls.length !== 1) throw new Error(`${key}: made ${urls.length} requests, expected 1`);
    const rows = result.jobs.map((j) => ({ id: j.id, site: j.site, jobUrl: j.jobUrl }));
    if (rows.length === 0) throw new Error(`${key}: returned no job`);
    if (rows.some((r) => !r.id)) throw new Error(`${key}: returned a job without an id`);
    rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return { url: urls[0], rows };
  } finally {
    HttpClient.prototype.get = original;
  }
}

export async function buildSnapshot(keys: string[]): Promise<IdentitySnapshot> {
  const snapshot: IdentitySnapshot = {};
  for (const key of [...keys].sort()) snapshot[key] = await identityOf(key);
  return snapshot;
}

async function main(): Promise<void> {
  Logger.overrideLogger(false);
  const keys = handRolledGreenhousePlugins();
  const snapshot = await buildSnapshot(keys);
  const text = `${JSON.stringify(snapshot, null, 2)}\n`;
  const rows = Object.values(snapshot).reduce((n, p) => n + p.rows.length, 0);
  if (process.argv.includes('--check')) {
    const committed = fs.readFileSync(SNAPSHOT_PATH, 'utf8');
    if (committed !== text) {
      process.stderr.write('greenhouse identity snapshot differs from the committed file\n');
      process.exit(1);
    }
    process.stdout.write(`snapshot matches: ${keys.length} plugins, ${rows} jobs\n`);
    return;
  }
  fs.writeFileSync(SNAPSHOT_PATH, text);
  process.stdout.write(`wrote ${path.relative(ROOT, SNAPSHOT_PATH)}: ${keys.length} plugins, ${rows} jobs\n`);
}

if (require.main === module) {
  main().catch((err: Error) => {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  });
}
