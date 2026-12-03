/**
 * Every source plugin must be wired in four shared files (AGENTS.md §5), or it
 * is invisible: `site.enum.ts`, `packages/plugins/index.ts`, `tsconfig.base.json`
 * and `jest.config.js`. This test reads the real files, so a plugin directory
 * added without its registration lines fails here instead of going unnoticed.
 */
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..', '..');
const PLUGINS = path.join(ROOT, 'packages', 'plugins');

/** Opt-in sources: built and tested, but deliberately left out of ALL_SOURCE_MODULES. */
const NOT_IN_INDEX = new Set(['source-tesla-playwright']);

const read = (...parts: string[]): string => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

const pluginIds = fs
  .readdirSync(PLUGINS, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name.startsWith('source-'))
  .map((entry) => entry.name)
  .sort();

const tsconfigPaths = Object.keys(JSON.parse(read('tsconfig.base.json')).compilerOptions.paths);
const jestConfig = read('jest.config.js');
const pluginsIndex = read('packages', 'plugins', 'index.ts');
const siteKeys = new Set(
  [...read('packages', 'models', 'src', 'enums', 'site.enum.ts').matchAll(/^\s*([A-Z0-9_]+)\s*=/gm)].map((m) => m[1]),
);

function siteKeysNamedBy(pluginId: string): string[] {
  const src = path.join(PLUGINS, pluginId, 'src');
  if (!fs.existsSync(src)) return [];
  return fs
    .readdirSync(src)
    .filter((file) => file.endsWith('.ts'))
    .flatMap((file) => [...fs.readFileSync(path.join(src, file), 'utf8').matchAll(/\bSite\.([A-Z0-9_]+)\b/g)])
    .map((m) => m[1]);
}

describe('source plugin registration', () => {
  it('finds the plugin directories', () => {
    expect(pluginIds.length).toBeGreaterThan(1000);
  });

  it('has a tsconfig.base.json path alias for every source plugin', () => {
    const known = new Set(tsconfigPaths);
    expect(pluginIds.filter((id) => !known.has(`@ever-jobs/${id}`))).toEqual([]);
  });

  it('has a jest.config.js moduleNameMapper entry for every source plugin', () => {
    expect(pluginIds.filter((id) => !jestConfig.includes(`'^@ever-jobs/${id}$'`))).toEqual([]);
  });

  it('imports every source plugin in packages/plugins/index.ts, except the opt-in ones', () => {
    const missing = pluginIds.filter((id) => !NOT_IN_INDEX.has(id) && !pluginsIndex.includes(`'./${id}'`));
    expect(missing).toEqual([]);
  });

  it('keeps the opt-in list honest', () => {
    expect([...NOT_IN_INDEX].filter((id) => pluginsIndex.includes(`'./${id}'`))).toEqual([]);
  });

  it('only names Site members that exist in site.enum.ts', () => {
    const unknown = pluginIds.flatMap((id) =>
      siteKeysNamedBy(id)
        .filter((key) => !siteKeys.has(key))
        .map((key) => `${id}: Site.${key}`),
    );
    expect(unknown).toEqual([]);
  });
});
