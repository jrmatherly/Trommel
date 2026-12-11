/**
 * Spec 10062 — the build runs without nx (nest for the API and CLI, tsc for the MCP),
 * unused dev packages stay out, and
 * the API image drops dev-optional packages (the Prisma CLI family) at prune.
 */

import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '..', '..');
const read = (...p: string[]): string => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

const pkg = JSON.parse(read('package.json')) as {
  scripts: Record<string, string>;
  devDependencies: Record<string, string>;
  overrides: Record<string, unknown>;
};
const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, unknown> };

describe('build tooling (Spec 10062)', () => {
  it('has no nx', () => {
    for (const file of ['nx.json', 'apps/api/project.json', 'apps/cli/project.json']) {
      expect(fs.existsSync(path.join(ROOT, file))).toBe(false);
    }
    expect(pkg.devDependencies.nx).toBeUndefined();
    expect(pkg.overrides.nx).toBeUndefined();
    expect(lock.packages['node_modules/nx']).toBeUndefined();
    expect(Object.values(pkg.scripts).filter((s) => /\bnx /.test(s))).toEqual([]);
  });

  it('builds with nest', () => {
    expect(pkg.scripts.build).toBe('nest build && nest build cli && npm run build -w @ever-jobs/mcp');
    expect(pkg.scripts['start:dev']).toBe('nest start api --watch');
    expect(pkg.scripts.lint).toBeUndefined();
  });

  it('carries no unused dev packages', () => {
    for (const name of ['eslint', '@typescript-eslint/eslint-plugin', '@typescript-eslint/parser', '@types/uuid']) {
      expect(pkg.devDependencies[name]).toBeUndefined();
    }
    expect(pkg.devDependencies['ts-loader']).toBeDefined();
  });

  it('prunes dev-optional packages from the runtime image', () => {
    expect(read('Dockerfile')).toMatch(/npm prune --omit=dev --omit=optional --workspaces=false/);
  });
});
