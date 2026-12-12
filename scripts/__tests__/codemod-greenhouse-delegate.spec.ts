import 'reflect-metadata';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { Logger } from '@nestjs/common';

import { CodemodReport, runCodemod } from '../codemod-greenhouse-delegate';
import { IdentitySnapshot, SNAPSHOT_PATH } from '../greenhouse-identity-snapshot';

/**
 * Spec 10067 §2.3 — the codemod that rewrites hand-rolled Greenhouse company
 * plugins to delegate to the shared plugin. Runs on a temporary tree written
 * from `fixtures/codemod-greenhouse-tree.json` (copies of real plugins, kept as
 * JSON so Jest and the type check never pick the copies up).
 */
const REPO = path.resolve(__dirname, '..', '..');
const TREE = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures', 'codemod-greenhouse-tree.json'), 'utf8'),
) as { files: Record<string, string> };
const SNAPSHOT = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8')) as IdentitySnapshot;
const PLUGINS = 'packages/plugins';
const ACI = `${PLUGINS}/source-company-acilearning`;
const ROBINHOOD = `${PLUGINS}/source-company-robinhood`;
const GENEVA = `${PLUGINS}/source-company-genevatrading`;

const roots: string[] = [];

function makeTree(): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'codemod-gh-')));
  roots.push(root);
  for (const [rel, content] of Object.entries(TREE.files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  return root;
}

/** Every file under `root`, by relative path, with its content. */
function readTree(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else out[path.relative(root, abs)] = fs.readFileSync(abs, 'utf8');
    }
  };
  walk(root);
  return out;
}

const run = (root: string, write: boolean): Promise<CodemodReport> => runCodemod({ root, write, snapshot: SNAPSHOT });

describe('codemod-greenhouse-delegate (Spec 10067)', () => {
  beforeAll(() => Logger.overrideLogger(false));
  afterAll(() => {
    Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose']);
    for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
  });

  it('reads a known-shape plugin into a descriptor, and a dry run writes nothing', async () => {
    const root = makeTree();
    const before = readTree(root);
    const report = await run(root, false);

    const aci = report.rewrite.find((r) => r.pkg === 'source-company-acilearning');
    expect(aci?.descriptor).toMatchObject({
      key: 'acilearning',
      enumKey: 'ACILEARNING',
      className: 'AciLearning',
      serviceName: 'AciLearningService',
      moduleName: 'AciLearningModule',
      displayName: 'ACI Learning',
      companyDomains: [],
      specNo: 10067,
      boards: [{ backend: 'greenhouse', slug: 'acilearning' }],
    });
    expect(aci?.descriptor.converted?.docComment).toMatch(/^\/\*\*\n \* ACI Learning, LLC/);
    expect(aci?.files[`${ACI}/src/aci-learning.service.ts`]).toContain("const ID_PREFIX = 'acilearning-';");

    const robinhood = report.rewrite.find((r) => r.pkg === 'source-company-robinhood');
    expect(robinhood?.descriptor.boards[0].slug).toBe('robinhoodjobs');
    expect(robinhood?.files[`${ROBINHOOD}/src/robinhood.service.ts`]).toContain("const ID_PREFIX = 'robinhood-';");

    expect(readTree(root)).toEqual(before);
  });

  it('stops on an unknown shape before writing any file', async () => {
    const root = makeTree();
    const service = path.join(root, ROBINHOOD, 'src', 'robinhood.service.ts');
    const source = fs.readFileSync(service, 'utf8');
    fs.writeFileSync(service, source.replace('@SourcePlugin(', 'const EXTRA = 1;\n\n@SourcePlugin('));
    const before = readTree(root);

    await expect(run(root, true)).rejects.toThrow(/unknown shape/);
    expect(readTree(root)).toEqual(before);
  });

  it('skips and reports a plugin that already delegates, and refuses stratolaunch by name', async () => {
    const root = makeTree();
    const before = readTree(root);
    const report = await run(root, true);
    const after = readTree(root);

    expect(report.alreadyDelegate).toEqual(['source-company-genevatrading']);
    expect(report.refused).toEqual([{ pkg: 'source-company-stratolaunch', reason: expect.stringMatching(/by name/) }]);
    for (const rel of Object.keys(before).filter((f) => f.startsWith(GENEVA) || f.includes('stratolaunch'))) {
      expect(after[rel]).toBe(before[rel]);
    }
  });

  it('gives a byte-identical tree when run twice', async () => {
    const root = makeTree();
    const first = await run(root, true);
    expect(first.rewrite.map((r) => r.pkg)).toEqual(['source-company-acilearning', 'source-company-robinhood']);
    const once = readTree(root);

    const second = await run(root, true);
    expect(second.rewrite).toEqual([]);
    expect(second.alreadyDelegate).toEqual([
      'source-company-acilearning',
      'source-company-genevatrading',
      'source-company-robinhood',
    ]);
    expect(readTree(root)).toEqual(once);
  });

  it('keeps the file names and holds the old fixture body unchanged under its board URL', async () => {
    const root = makeTree();
    await run(root, true);
    const after = readTree(root);

    expect(Object.keys(after).filter((f) => f.startsWith(`${ACI}/`)).sort()).toEqual([
      `${ACI}/__tests__/aci-learning.service.spec.ts`,
      `${ACI}/__tests__/fixtures/acilearning-boards.json`,
      `${ACI}/package.json`,
      `${ACI}/src/aci-learning.module.ts`,
      `${ACI}/src/aci-learning.service.ts`,
      `${ACI}/src/index.ts`,
      `${ACI}/tsconfig.json`,
    ]);
    for (const [dir, key, url] of [
      [ACI, 'acilearning', 'https://boards-api.greenhouse.io/v1/boards/acilearning/jobs'],
      [ROBINHOOD, 'robinhood', 'https://boards-api.greenhouse.io/v1/boards/robinhoodjobs/jobs'],
    ]) {
      const old = JSON.parse(TREE.files[`${dir}/__tests__/fixtures/${key}-jobs.json`]);
      const boards = JSON.parse(after[`${dir}/__tests__/fixtures/${key}-boards.json`]);
      expect(Object.keys(boards.responses)).toEqual([url]);
      expect(boards.responses[url]).toEqual(old);
      expect(after[`${dir}/__tests__/fixtures/${key}-jobs.json`]).toBeUndefined();
      const ids = boards.expected.map((e: { id: string }) => e.id).sort();
      expect(ids).toEqual(SNAPSHOT[`source-company-${key}`].rows.map((r) => r.id));
    }
    // The module, index and package files are left alone.
    for (const rel of [`${ACI}/src/aci-learning.module.ts`, `${ACI}/src/index.ts`, `${ACI}/package.json`]) {
      expect(after[rel]).toBe(TREE.files[rel]);
    }
  });

  it('writes specs that pass on the converted plugins', async () => {
    const root = makeTree();
    await run(root, true);
    const out = path.join(root, 'jest-result.json');
    try {
      execFileSync(
        process.execPath,
        [
          path.join(REPO, 'node_modules', 'jest', 'bin', 'jest.js'),
          '--roots',
          path.join(root, PLUGINS),
          // The tree sits outside the repo, so bare imports resolve from the repo's node_modules.
          '--modulePaths',
          path.join(REPO, 'node_modules'),
          '--no-watchman',
          '--json',
          '--outputFile',
          out,
        ],
        { cwd: REPO, stdio: 'pipe', env: { ...process.env, CI: '1' } },
      );
    } catch {
      // A failing spec exits non-zero; the result file says which.
    }
    const result = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(result.numTotalTestSuites).toBe(3);
    expect(result.numFailedTests).toBe(0);
    expect(result.numPassedTests).toBeGreaterThan(30);
  }, 180_000);
});
