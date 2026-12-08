/**
 * The MCP server cannot import the `Site` enum (its image carries only
 * `apps/mcp/src`), so it reads a generated copy of every source id
 * (Spec 10005 §4.3). This test fails when that copy drifts from the enum, when
 * a curated row names an id the enum lacks, and when a source count is written
 * as a literal in the MCP server's code or README.
 *
 * Regenerate the copy with `npm run generate:mcp-sources`.
 */
import * as fs from 'fs';
import * as path from 'path';

import { ALL_SOURCE_IDS } from '../../apps/mcp/src/source-ids.generated';
import { listSources, MCP_DEFAULT_SEARCH_CATEGORIES } from '../../apps/mcp/src/tools';
import { DEFAULT_SEARCH_CATEGORIES } from '../../packages/models/src/enums/site-category.enum';
import { Site } from '../../packages/models/src/enums/site.enum';
import { RETIRED_SOURCES } from '../../packages/plugin/src/config/retired-sources';
import { sourceRows } from '../generate-mcp-source-ids';

const ROOT = path.resolve(__dirname, '..', '..');
const MCP = path.join(ROOT, 'apps', 'mcp');
// Up to two words may sit between the number and the noun ("158 curated sources", "**21** Job Boards").
const COUNT_LITERAL = /\b\d{2,5}\+?\**\s+(\w+\s+){0,2}(sources|ats|boards|platforms)\b/i;

function difference(a: Set<string>, b: Set<string>): string[] {
  return [...a].filter((x) => !b.has(x)).sort();
}

function tsFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return tsFiles(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

describe('MCP source ids (Spec 10005 §4.3)', () => {
  const enumIds = new Set<string>(Object.values(Site));
  // Spec 10022 — retired sources keep their Site value until 0.9.0 but are not offered.
  const retiredIds = new Set<string>(RETIRED_SOURCES);
  const offeredIds = new Set([...enumIds].filter((id) => !retiredIds.has(id)));
  const generatedIds = new Set(ALL_SOURCE_IDS.map((s) => s.id));

  it('the generated list holds exactly the Site values that are not retired', () => {
    const missing = difference(offeredIds, generatedIds);
    const extra = difference(generatedIds, offeredIds);
    expect({ missing: missing.slice(0, 20), extra: extra.slice(0, 20) }).toEqual({ missing: [], extra: [] });
    expect(ALL_SOURCE_IDS).toHaveLength(offeredIds.size);
  });

  it('no curated row and no guide line names a retired source', () => {
    const curated = listSources('all').sources.map((s) => s.id);
    expect(curated.filter((id) => retiredIds.has(id))).toEqual([]);
    const guide = fs.readFileSync(path.join(MCP, 'src', 'index.ts'), 'utf8');
    expect([...retiredIds].filter((id) => new RegExp(`\\b${id}\\b`).test(guide))).toEqual([]);
  });

  it('every generated category is the one its plugin declares', () => {
    const declared = new Map(sourceRows().map((r) => [r.id, r.category]));
    const stale = ALL_SOURCE_IDS.filter((r) => declared.get(r.id) !== r.category).map((r) => r.id);
    expect(stale.slice(0, 20)).toEqual([]);
  });

  it('every curated id is a Site value', () => {
    const curated = new Set(listSources('all').sources.map((s) => s.id));
    expect(difference(curated, enumIds).slice(0, 20)).toEqual([]);
  });

  it.each(['across 166+ sources', 'the 158 curated sources', '- **21** Job Boards', '28+ ATS platforms'])(
    'the count pattern catches "%s"',
    (text) => expect(COUNT_LITERAL.test(text)).toBe(true),
  );

  it('no source count is written as a literal in apps/mcp/src or its README', () => {
    const files = [...tsFiles(path.join(MCP, 'src')), path.join(MCP, 'README.md')];
    const hits = files.flatMap((file) =>
      fs
        .readFileSync(file, 'utf8')
        .split('\n')
        .map((line, i) => ({ line, at: `${path.relative(ROOT, file)}:${i + 1}` }))
        .filter(({ line }) => COUNT_LITERAL.test(line))
        .map(({ line, at }) => `${at}: ${line.trim()}`),
    );
    expect(hits).toEqual([]);
  });

  // Spec 10006 §4.4: the guide named `ziprecruiter` and `sercanto`, which a caller then sent and got a 400.
  it('the guide names only source ids that are Site values', () => {
    const source = fs.readFileSync(path.join(MCP, 'src', 'index.ts'), 'utf8');
    const lines = source.split('\n').filter((line) => /^- \*\*[^*]+\*\*: /.test(line));
    expect(lines.length).toBeGreaterThanOrEqual(5);
    const ids = lines.flatMap((line) =>
      line
        .replace(/^- \*\*[^*]+\*\*: /, '')
        .replace(/,?\s*and more\s*$/, '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    );
    expect(ids.length).toBeGreaterThan(50);
    expect(ids.filter((id) => !enumIds.has(id))).toEqual([]);
  });

  it('the search_jobs description does not name Sercanto, which has no source', () => {
    expect(fs.readFileSync(path.join(MCP, 'src', 'index.ts'), 'utf8')).not.toMatch(/sercanto/i);
  });
});

// Spec 10014: the MCP server's copy of the categories that mean every default source.
describe('MCP default search categories', () => {
  it('equal DEFAULT_SEARCH_CATEGORIES', () => {
    expect([...MCP_DEFAULT_SEARCH_CATEGORIES]).toEqual([...DEFAULT_SEARCH_CATEGORIES]);
  });
});
