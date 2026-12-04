/**
 * `tool_manifest.json` is written by hand and nothing loads it at runtime, so
 * this checks the parts that drift: the inputs, the listed sites, the routes,
 * the source count, the docs path and the pagination and dedup output fields.
 */
import { readdirSync, readFileSync } from 'fs';
import * as path from 'path';
import 'reflect-metadata';
import { getMetadataStorage } from 'class-validator';
import { ScraperInputDto } from '@ever-jobs/models';

const ROOT = path.join(__dirname, '..', '..');

const manifest = JSON.parse(readFileSync(path.join(ROOT, 'tool_manifest.json'), 'utf8')) as {
  capabilities: { job_search: { supported_sites: Record<string, string[]> } };
  usage: { api: { endpoints?: string[] } };
  input_schema: { properties: Record<string, unknown> };
  output_schema: { properties: Record<string, unknown> };
};

// The REST path deletes a caller's caCert (apps/api/src/jobs/search-input.ts) unless the operator opts in.
const SERVER_ONLY = new Set(['caCert']);

const dtoFields = [
  ...new Set(getMetadataStorage().getTargetValidationMetadatas(ScraperInputDto, '', true, false).map((m) => m.propertyName)),
];

const siteValues = new Set(
  [...readFileSync(path.join(ROOT, 'packages/models/src/enums/site.enum.ts'), 'utf8').matchAll(/=\s*'([^']+)'/g)].map((m) => m[1]),
);

const listedSites = Object.values(manifest.capabilities.job_search.supported_sites).flat();

function controllerFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return controllerFiles(full);
    return e.name.endsWith('.controller.ts') ? [full] : [];
  });
}

function segment(arg: string | undefined): string {
  return arg ? arg.replace(/^['"`]|['"`]$/g, '') : '';
}

// The app sets no global prefix (apps/api/src/main.ts), so a route is the controller path joined to the handler path.
const controllerRoutes = controllerFiles(path.join(ROOT, 'apps/api/src')).flatMap((file) => {
  const src = readFileSync(file, 'utf8');
  const base = segment(/@Controller\(\s*([^)]*?)\s*\)/.exec(src)?.[1]);
  return [...src.matchAll(/@(Get|Post|Put|Patch|Delete)\(\s*([^)]*?)\s*\)/g)].map(
    ([, method, arg]) => `${method.toUpperCase()} /${[base, segment(arg)].filter(Boolean).join('/')}`,
  );
});

describe('tool_manifest.json drift', () => {
  it('advertises every ScraperInputDto field except the server-only ones', () => {
    expect(Object.keys(manifest.input_schema.properties).sort()).toEqual(dtoFields.filter((f) => !SERVER_ONLY.has(f)).sort());
  });

  it('lists only sites that exist in the Site enum', () => {
    expect(listedSites.filter((s) => !siteValues.has(s))).toEqual([]);
  });

  it('lists exactly the routes the API controllers declare', () => {
    expect([...(manifest.usage.api.endpoints ?? [])].sort()).toEqual(controllerRoutes.sort());
  });

  it('does not state a stale source count or the old docs path', () => {
    const text = JSON.stringify(manifest);
    expect(text).not.toMatch(/65\+ (sources|job boards)/);
    expect(text).not.toContain('/api/docs');
  });

  it('advertises the pagination and dedup output fields', () => {
    for (const key of ['deduped', 'raw_count', 'dedup_metrics', 'per_source', 'per_source_summary', 'total_pages', 'current_page', 'page_size', 'next_page', 'previous_page']) {
      expect(manifest.output_schema.properties).toHaveProperty(key);
    }
  });
});
