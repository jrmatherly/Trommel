/**
 * Every source plugin must be wired in four shared files (AGENTS.md §5), or it
 * is invisible: `site.enum.ts`, `packages/plugins/index.ts`, `tsconfig.base.json`
 * and `jest.config.js`. This test reads the real files, so a plugin directory
 * added without its registration lines fails here instead of going unnoticed.
 */
import * as fs from 'fs';
import * as path from 'path';

import { normalizeCompanyHost } from '../../packages/common/src/utils/site-from-domain';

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

/** Every `src/*.ts` file of every source plugin, read once. */
const sources: { id: string; file: string; text: string }[] = pluginIds.flatMap((id) => {
  const src = path.join(PLUGINS, id, 'src');
  if (!fs.existsSync(src)) return [];
  return fs
    .readdirSync(src)
    .filter((file) => file.endsWith('.ts'))
    .map((file) => ({ id, file, text: fs.readFileSync(path.join(src, file), 'utf8') }));
});

const offenders = (pattern: RegExp): string[] =>
  sources.filter(({ text }) => pattern.test(text)).map(({ id, file }) => `${id}/src/${file}`);

/** The module classes imported from `./<id>` and the entries of the ALL_SOURCE_MODULES array. */
const importedModules = new Map(
  [...pluginsIndex.matchAll(/^import\s*\{\s*(\w+)\s*\}\s*from\s*'\.\/(source-[^']+)';/gm)].map((m) => [m[2], m[1]]),
);
const registeredModules = new Set(
  pluginsIndex
    .slice(pluginsIndex.indexOf('export const ALL_SOURCE_MODULES'))
    .split('\n')
    .map((line) => /^\s*(\w+),?\s*$/.exec(line)?.[1])
    .filter((name): name is string => Boolean(name)),
);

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
    expect(pluginIds.filter((id) => !NOT_IN_INDEX.has(id) && !importedModules.has(id))).toEqual([]);
  });

  it('lists every imported module in ALL_SOURCE_MODULES', () => {
    expect(registeredModules.size).toBeGreaterThan(1000);
    const unlisted = [...importedModules].filter(([, name]) => !registeredModules.has(name)).map(([id]) => id);
    expect(unlisted).toEqual([]);
  });

  it('keeps the opt-in list honest', () => {
    expect([...NOT_IN_INDEX].filter((id) => importedModules.has(id))).toEqual([]);
  });

  it('only names Site members that exist in site.enum.ts', () => {
    const unknown = sources.flatMap(({ id, text }) =>
      [...text.matchAll(/\bSite\.([A-Z0-9_]+)\b/g)].filter((m) => !siteKeys.has(m[1])).map((m) => `${id}: Site.${m[1]}`),
    );
    expect(unknown).toEqual([]);
  });
});

/** AGENTS.md rules 4 and 10 and the cross-check list, which were prose only. */
describe('source plugin boundaries', () => {
  it('never imports another plugin package', () => {
    expect(offenders(/from\s+['"]@ever-jobs\/(source|store|dedup|merge|liveness|legitimacy|career)-/)).toEqual([]);
  });

  // A bare `fetch(` is not checked: the Tesla plugins call it inside a browser page, which is allowed.
  it('imports no HTTP client other than the @ever-jobs/common one', () => {
    expect(offenders(/from\s+['"](axios|got|node-fetch|undici)['"]/)).toEqual([]);
  });

  it('does not use console.log', () => {
    expect(offenders(/\bconsole\.log\(/)).toEqual([]);
  });
});

const readJson = (file: string): Record<string, unknown> | undefined =>
  fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;

const layoutProblems = (id: string): string[] => {
  const dir = path.join(PLUGINS, id);
  const problems: string[] = [];
  const pkg = readJson(path.join(dir, 'package.json'));
  if (!pkg) problems.push('no package.json');
  else {
    if (pkg.name !== `@ever-jobs/${id}`) problems.push(`package.json name is ${String(pkg.name)}`);
    if (pkg.main !== 'src/index.ts') problems.push(`package.json main is ${String(pkg.main)}`);
  }
  const tsconfig = readJson(path.join(dir, 'tsconfig.json'));
  if (!tsconfig) problems.push('no tsconfig.json');
  else if (tsconfig.extends !== '../../../tsconfig.base.json') problems.push(`tsconfig.json extends ${String(tsconfig.extends)}`);
  if (!fs.existsSync(path.join(dir, 'src', 'index.ts'))) problems.push('no src/index.ts');
  return problems;
};

describe('source plugin package layout', () => {
  it('has package.json, tsconfig.json and src/index.ts in the documented shape', () => {
    const problems = pluginIds.flatMap((id) => layoutProblems(id).map((p) => `${id}: ${p}`));
    expect(problems).toEqual([]);
  });
});

/** Each host a plugin declares in an inline `companyDomains` array, normalised as `PluginRegistry` does. */
const declaredHosts: { id: string; host: string }[] = sources.flatMap(({ id, text }) =>
  [...text.matchAll(/companyDomains\s*:\s*\[([^\]]*)\]/g)].flatMap((m) =>
    [...m[1].matchAll(/(['"`])(.*?)\1/g)].map((q) => ({ id, host: normalizeCompanyHost(q[2]) })).filter(({ host }) => host),
  ),
);

describe('companyDomains', () => {
  it('never claims one host from two plugins', () => {
    const owners = new Map<string, Set<string>>();
    for (const { id, host } of declaredHosts) owners.set(host, (owners.get(host) ?? new Set()).add(id));
    const clashes = [...owners].filter(([, ids]) => ids.size > 1).map(([host, ids]) => `${host}: ${[...ids].join(', ')}`);
    expect(clashes).toEqual([]);
  });

  it('finds the declarations', () => {
    expect(declaredHosts.length).toBeGreaterThan(100);
  });
});
