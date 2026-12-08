/**
 * Spec 1689 — the Jest TypeScript transformer is selectable. `@swc/jest` is the
 * fast default (transpile-only); `JEST_TRANSFORMER=ts-jest` restores the
 * pre-fork-sync ts-jest config that type-checks specs as they run, and
 * `npm run test:typed` (scripts/jest-typed.ts) forces it.
 */

import * as path from 'path';
import type { Config } from 'jest';

import { applyTypedTransformer, TYPED_TRANSFORMER } from '../jest-typed';

const REPO_ROOT = path.join(__dirname, '..', '..');
const CONFIG_PATH = path.join(REPO_ROOT, 'jest.config.js');
const TS_KEY = '^.+\\.tsx?$';
// The ESM-only packages transformed in both modes: uuid, and entities since Spec 10034.
const UUID_KEY = '[/\\\\]node_modules[/\\\\](uuid|entities)[/\\\\].+\\.js$';

type TransformEntry = [string, Record<string, unknown>];

/** Evaluate jest.config.js afresh with `JEST_TRANSFORMER` set to `value`. */
function loadConfig(value: string | undefined): Config {
  const saved = process.env.JEST_TRANSFORMER;
  if (value === undefined) delete process.env.JEST_TRANSFORMER;
  else process.env.JEST_TRANSFORMER = value;
  try {
    let config: Config | undefined;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      config = require(CONFIG_PATH) as Config;
    });
    return config as Config;
  } finally {
    if (saved === undefined) delete process.env.JEST_TRANSFORMER;
    else process.env.JEST_TRANSFORMER = saved;
  }
}

function tsTransform(config: Config): TransformEntry {
  return (config.transform as Record<string, TransformEntry>)[TS_KEY];
}

describe('jest.config.js transformer switch (Spec 1689)', () => {
  it('defaults to @swc/jest with Nest-safe decorator settings and no preset', () => {
    const config = loadConfig(undefined);
    const [name, options] = tsTransform(config);
    expect(name).toBe('@swc/jest');
    expect(config.preset).toBeUndefined();
    const jsc = options.jsc as { transform: Record<string, unknown> };
    expect(jsc.transform).toMatchObject({
      legacyDecorator: true,
      decoratorMetadata: true,
      useDefineForClassFields: false,
    });
  });

  it('treats an empty value and an explicit "swc" as the default', () => {
    expect(tsTransform(loadConfig(''))[0]).toBe('@swc/jest');
    expect(tsTransform(loadConfig('swc'))[0]).toBe('@swc/jest');
  });

  it('JEST_TRANSFORMER=ts-jest restores the pre-fork-sync ts-jest transform + preset', () => {
    const config = loadConfig('ts-jest');
    expect(config.preset).toBe('ts-jest');
    expect(tsTransform(config)).toEqual(['ts-jest', { tsconfig: 'tsconfig.base.json' }]);
  });

  it('accepts the value case- and whitespace-insensitively', () => {
    expect(tsTransform(loadConfig(' TS-JEST '))[0]).toBe('ts-jest');
  });

  it('throws on an unknown value instead of silently falling back', () => {
    expect(() => loadConfig('babel')).toThrow(/Unknown JEST_TRANSFORMER "babel".*swc, ts-jest/);
  });

  it('changes nothing but the TypeScript transform between modes', () => {
    const swc = loadConfig(undefined);
    const typed = loadConfig('ts-jest');
    const uuid = ['ts-jest', { tsconfig: 'tsconfig.base.json', diagnostics: false }];
    expect((swc.transform as Record<string, unknown>)[UUID_KEY]).toEqual(uuid);
    expect((typed.transform as Record<string, unknown>)[UUID_KEY]).toEqual(uuid);
    expect(typed.moduleNameMapper).toEqual(swc.moduleNameMapper);
    expect(typed.testMatch).toEqual(swc.testMatch);
    expect(typed.roots).toEqual(swc.roots);
    expect(typed.maxWorkers).toBe(swc.maxWorkers);
    expect(typed.testTimeout).toBe(swc.testTimeout);
  });
});

describe('scripts/jest-typed.ts (npm run test:typed)', () => {
  it('forces ts-jest, even over an explicit swc in the caller env', () => {
    const env: NodeJS.ProcessEnv = { JEST_TRANSFORMER: 'swc', OTHER: 'kept' };
    applyTypedTransformer(env);
    expect(env).toEqual({ JEST_TRANSFORMER: TYPED_TRANSFORMER, OTHER: 'kept' });
    expect(TYPED_TRANSFORMER).toBe('ts-jest');
  });

  it('is what the test:typed script runs — through ts-node, not `node -e`', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pkg = require(path.join(REPO_ROOT, 'package.json')) as {
      scripts: Record<string, string>;
    };
    const script = pkg.scripts['test:typed'];
    expect(script).toMatch(/^ts-node .*scripts\/jest-typed\.ts$/);
    // `node -e` leaks into Jest's worker execArgv and re-runs the program in
    // every worker, breaking multi-file runs.
    expect(script).not.toMatch(/node\s+-e/);
  });
});

// Fork (Spec 10003): most *.e2e-spec.ts files scrape real job sites, so Jest
// matches them only when EVER_JOBS_E2E is exactly '1'.
describe('jest.config.js live e2e opt-in (fork)', () => {
  function testMatchWith(value: string | undefined): string[] {
    const saved = process.env.EVER_JOBS_E2E;
    if (value === undefined) delete process.env.EVER_JOBS_E2E;
    else process.env.EVER_JOBS_E2E = value;
    try {
      let config: Config | undefined;
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        config = require(CONFIG_PATH) as Config;
      });
      return (config as Config).testMatch as string[];
    } finally {
      if (saved === undefined) delete process.env.EVER_JOBS_E2E;
      else process.env.EVER_JOBS_E2E = saved;
    }
  }

  it.each([undefined, '', '0', 'true'])('excludes e2e specs when EVER_JOBS_E2E is %p', (value) => {
    const match = testMatchWith(value);
    expect(match).toContain('**/__tests__/**/*.spec.ts');
    expect(match.some((m) => m.includes('e2e-spec'))).toBe(false);
  });

  it("includes e2e specs when EVER_JOBS_E2E is '1'", () => {
    expect(testMatchWith('1')).toContain('**/__tests__/**/*.e2e-spec.ts');
  });
});

// Fork: one worker exists for the live e2e suites and for CI, which sizes its
// own workers; a local run uses half the cores, so a wide run is not 31 minutes.
describe('jest.config.js workers (fork)', () => {
  function maxWorkersWith(env: { CI?: string; EVER_JOBS_E2E?: string }): Config['maxWorkers'] {
    const keys = ['CI', 'EVER_JOBS_E2E'] as const;
    const saved = keys.map((k) => process.env[k]);
    for (const k of keys) {
      if (env[k] === undefined) delete process.env[k];
      else process.env[k] = env[k];
    }
    try {
      let config: Config | undefined;
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        config = require(CONFIG_PATH) as Config;
      });
      return (config as Config).maxWorkers;
    } finally {
      keys.forEach((k, i) => {
        if (saved[i] === undefined) delete process.env[k];
        else process.env[k] = saved[i];
      });
    }
  }

  it('runs one worker in CI and for the live e2e suites', () => {
    expect(maxWorkersWith({ CI: 'true' })).toBe(1);
    expect(maxWorkersWith({ EVER_JOBS_E2E: '1' })).toBe(1);
  });

  it('runs half the cores locally', () => {
    expect(maxWorkersWith({})).toBe('50%');
  });

  it('points `npm test` at the core suites, as `make test` does', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pkg = require(path.join(REPO_ROOT, 'package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts.test).toBe('npm run test:core');
  });
});
