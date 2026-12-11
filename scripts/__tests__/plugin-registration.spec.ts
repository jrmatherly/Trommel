/**
 * Every source plugin must be wired in four shared files (AGENTS.md §5), or it
 * is invisible: `site.enum.ts`, `packages/plugins/index.ts`, `tsconfig.base.json`
 * and `jest.config.js`; and since Spec 10032 tagged in `SOURCE_MARKETS`. This test reads the real files, so a plugin directory
 * added without its registration lines fails here instead of going unnoticed.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { normalizeCompanyHost } from '../../packages/common/src/utils/site-from-domain';
import { SOURCE_MARKETS } from '../../packages/plugin/src/config/source-markets';
import { RETIRED_SOURCES } from '../../packages/plugin/src/config/retired-sources';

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

/** Every entry under `dir`, nested ones included and sorted (Spec 10061); `[]` when it is missing. */
const listDir = (dir: string): string[] =>
  fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).sort() : [];

/** Every `.ts` file under every source plugin's `src/`, read once. */
const sources: { id: string; file: string; text: string }[] = pluginIds.flatMap((id) => {
  const src = path.join(PLUGINS, id, 'src');
  return listDir(src)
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

  it('documents a source count the tree still meets', () => {
    const text = ['README.md', 'docs/FAQ.md', 'docs/PLUGIN_ARCHITECTURE.md'].map((file) => read(file)).join('\n');
    const floors = [...text.matchAll(/more than ([\d,]+) sources/g)].map((m) => Number(m[1].replace(/,/g, '')));
    expect(floors.length).toBeGreaterThanOrEqual(4);
    for (const floor of floors) {
      expect(pluginIds.length).toBeGreaterThanOrEqual(floor);
      expect(pluginIds.length - floor).toBeLessThan(500);
    }
  });
});

/**
 * Spec 10045 — a delegating plugin hands its search to `registry.getScraper(Site.X)`.
 * No manifest field names that backend, so no startup check can read it; at runtime
 * the miss is only a `not_registered` row. This catches the wiring bug in CI instead.
 */
describe('delegating plugins', () => {
  const siteValues = new Map(
    [...read('packages', 'models', 'src', 'enums', 'site.enum.ts').matchAll(/^\s*([A-Z0-9_]+)\s*=\s*'([^']+)'/gm)].map((m) => [m[1], m[2]]),
  );
  const retired = new Set<string>(RETIRED_SOURCES);
  /** Site key -> the plugin in ALL_SOURCE_MODULES whose `@SourcePlugin` declares it. */
  const declaredBy = new Map<string, string>();
  for (const { id, text } of sources) {
    const module = importedModules.get(id);
    if (!module || !registeredModules.has(module)) continue;
    // Other keys may come before `site:`; a site named through a constant is not matched, so a
    // delegation to one fails here (the safe direction). Only literal `getScraper(Site.X)` is read.
    for (const m of text.matchAll(/@SourcePlugin\(\{[^)]*?\bsite:\s*Site\.([A-Z0-9_]+)/g)) declaredBy.set(m[1], id);
  }
  const targets = sources.flatMap(({ id, file, text }) =>
    [...text.matchAll(/getScraper\(\s*Site\.([A-Z0-9_]+)\s*\)/g)].map((m) => ({ where: `${id}/src/${file}`, key: m[1] })),
  );

  it('finds the delegations', () => {
    expect(targets.length).toBeGreaterThan(700);
  });

  it('hand their search only to a registered, unretired plugin', () => {
    const broken = targets
      .filter(({ key }) => !declaredBy.has(key) || retired.has(siteValues.get(key) ?? ''))
      .map(({ where, key }) => `${where}: Site.${key}`);
    expect(broken).toEqual([]);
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

type Rule = 'pacing' | 'noServiceSpec' | 'noDiagnostic' | 'noMarketTag';
const BASELINE_FILE = path.join(__dirname, 'fixtures', 'plugin-rules-baseline.json');
const UPDATE = process.env.UPDATE_PLUGIN_RULES_BASELINE === '1';

/** Reads the rule's list. In update mode it first drops ids no longer in `now`; it never adds one to an existing list. */
function baselineFor(rule: Rule, now: string[]): string[] {
  const all = (readJson(BASELINE_FILE) ?? {}) as Partial<Record<Rule, string[]>>;
  if (UPDATE) {
    all[rule] = (all[rule] ?? now).filter((id) => now.includes(id)).sort();
    fs.mkdirSync(path.dirname(BASELINE_FILE), { recursive: true });
    fs.writeFileSync(BASELINE_FILE, JSON.stringify(all, null, 2) + '\n');
  }
  return all[rule] ?? [];
}

const expectNone = (ids: string[], hint: string): void => {
  try {
    expect(ids).toEqual([]);
  } catch (err) {
    throw new Error(`${hint}\n\n${(err as Error).message}`);
  }
};

function describeBaselinedRule(rule: Rule, title: string, now: string[]): void {
  const baseline = baselineFor(rule, now);
  it(`${title}: no new offender`, () => {
    expectNone(
      now.filter((id) => !baseline.includes(id)),
      'New offender. Fix the plugin. If this is an allowlisted plugin that upstream renamed, rename its line in scripts/__tests__/fixtures/plugin-rules-baseline.json by hand.',
    );
  });
  it(`${title}: the baseline lists no plugin that has stopped offending`, () => {
    expectNone(
      baseline.filter((id) => !now.includes(id)),
      'Remove these lines: UPDATE_PLUGIN_RULES_BASELINE=1 npx jest --testPathPatterns scripts/__tests__/plugin-registration',
    );
  });
}

/** Since Spec 1690 pacing lives in HttpClient. A port that needs a fixed browser wait is listed here with its reason. */
const PACING = /\brandomSleep\b|(?<![.\w])sleep\(|\bsetTimeout\(|\.waitForTimeout\(/;
const PACING_ALLOWED: Record<string, string> = {};
const pacingNow = [...new Set(sources.filter(({ text }) => PACING.test(text)).map(({ id }) => id))].sort();

describe('plugin rules with a baseline', () => {
  describeBaselinedRule(
    'pacing',
    'no sleep, private delay or fixed browser wait in plugin source',
    pacingNow.filter((id) => !(id in PACING_ALLOWED)),
  );
  it('keeps PACING_ALLOWED honest', () => {
    expect(Object.keys(PACING_ALLOWED).filter((id) => !pacingNow.includes(id))).toEqual([]);
  });
});

/** Removes comments and test titles, so a mention there does not count as code. */
function stripNonCode(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1')
    .replace(/\b(it|test|describe)(\.(?:each|only|skip))?(\s*\(\s*)(['"`])(?:\\.|(?!\4)[\s\S])*\4/g, '$1$2$3$4$4');
}

/** A mention of a diagnostic, unless it only asserts that there is none. */
const DIAGNOSTIC = /\bdiagnostics?\b(?!\??\)\s*\.(toBeUndefined|toBeNull|toBeFalsy)\()/;

const serviceSpecs = (dir: string): string[] =>
  listDir(path.join(dir, '__tests__'))
    .filter((file) => file.endsWith('.service.spec.ts'))
    .map((file) => path.join(dir, '__tests__', file));
/** A package with no `src/*.service.ts` has nothing to spec and is skipped. */
const lacksServiceSpec = (dir: string): boolean =>
  listDir(path.join(dir, 'src')).some((file) => file.endsWith('.service.ts')) && serviceSpecs(dir).length === 0;

const withoutServiceSpec = pluginIds.filter((id) => lacksServiceSpec(path.join(PLUGINS, id)));
const specsWithoutDiagnostic = pluginIds.filter((id) => {
  const specs = serviceSpecs(path.join(PLUGINS, id));
  return specs.length > 0 && !DIAGNOSTIC.test(stripNonCode(specs.map((f) => fs.readFileSync(f, 'utf8')).join('\n')));
});

describe('stripNonCode', () => {
  it('drops comments and test titles, keeps code and URLs', () => {
    const src = [
      '// diagnostics in a comment',
      '/* diagnostics in a block */',
      "it('returns diagnostics', () => {",
      "  const url = 'https://x.test/a'; expect(res.jobs).toEqual([]);",
      '});',
    ].join('\n');
    const out = stripNonCode(src);
    expect(out).not.toMatch(/diagnostics/);
    expect(out).toContain('https://x.test/a');
  });
  it('does not count an assertion that there is no diagnostic', () => {
    expect(DIAGNOSTIC.test('expect(res.diagnostics).toBeUndefined();')).toBe(false);
    expect(DIAGNOSTIC.test("expect(res.diagnostics?.reason).toBe('blocked');")).toBe(true);
  });
});

describe('service spec rule skip', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'svc-spec-'));
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const make = (name: string, files: string[]): string => {
    for (const file of files) {
      fs.mkdirSync(path.dirname(path.join(tmp, name, file)), { recursive: true });
      fs.writeFileSync(path.join(tmp, name, file), '');
    }
    return path.join(tmp, name);
  };
  it('skips a package with no src/*.service.ts and fails one with a service but no spec', () => {
    expect(lacksServiceSpec(make('helper', ['src/index.ts']))).toBe(false);
    expect(lacksServiceSpec(make('bare', ['src/foo.service.ts']))).toBe(true);
    expect(lacksServiceSpec(make('ok', ['src/foo.service.ts', '__tests__/foo-csb.service.spec.ts']))).toBe(false);
  });
});

describe('plugin rules with a baseline: service specs', () => {
  describeBaselinedRule('noServiceSpec', 'every source plugin has __tests__/*.service.spec.ts', withoutServiceSpec);
  describeBaselinedRule('noDiagnostic', 'every service spec asserts on a diagnostic', specsWithoutDiagnostic);
});

/** Spec 10032 — each plugin's `Site` value, from `site: Site.<KEY>` in its `@SourcePlugin` and the key's value in site.enum.ts. */
const siteValueByKey = new Map(
  [...read('packages', 'models', 'src', 'enums', 'site.enum.ts').matchAll(/^\s*([A-Z0-9_]+)\s*=\s*'([^']+)'/gm)].map((m) => [m[1], m[2]]),
);
const siteOfPlugin = new Map<string, string>();
for (const { id, text } of sources) {
  // `site: Site.KEY`, or `site: SOME_CONST` with `SOME_CONST = Site.KEY` in the same plugin
  const ref = /@SourcePlugin\(\{[\s\S]*?\bsite:\s*([A-Za-z0-9_.]+)/.exec(text)?.[1];
  if (!ref || siteOfPlugin.has(id)) continue;
  const key = ref.startsWith('Site.')
    ? ref.slice('Site.'.length)
    : sources
        .filter((s) => s.id === id)
        .map((s) => new RegExp(`\\b${ref}\\b[^=\\n]*=\\s*Site\\.([A-Z0-9_]+)`).exec(s.text)?.[1])
        .find(Boolean);
  const value = key ? siteValueByKey.get(key) : undefined;
  if (value) siteOfPlugin.set(id, value);
}
const tagged = new Set(Object.keys(SOURCE_MARKETS));
const untaggedNow = [...siteOfPlugin].filter(([, site]) => !tagged.has(site)).map(([id]) => id).sort();

describe('market tags (Spec 10032)', () => {
  it('finds the Site of every plugin (Spec 10037)', () => {
    expect(pluginIds.filter((id) => !siteOfPlugin.has(id))).toEqual([]);
  });
  it('tags only sites that a plugin declares', () => {
    const declared = new Set(siteOfPlugin.values());
    expect([...tagged].filter((site) => !declared.has(site))).toEqual([]);
  });
  describeBaselinedRule('noMarketTag', 'every plugin has a SOURCE_MARKETS tag', untaggedNow);
});
