/**
 * codemod-greenhouse-delegate.ts — Spec 10067 §2.3
 *
 * Rewrites each hand-rolled Greenhouse company plugin
 * (`packages/plugins/source-company-*` whose service names `api.greenhouse.io`
 * and calls no `getScraper(`) into a plugin that delegates to the shared
 * Greenhouse plugin, using the delegating generator's converted mode
 * (`scaffold-ats-delegate-company-source.ts`). Per plugin it:
 *   1. extracts the literals (key, `Site` enum key, class, module and service
 *      names, file names, display name, board slug, `companyDomains`, the doc
 *      comment above the board URL);
 *   2. replaces those literals with placeholders, drops comments and
 *      whitespace, and accepts the plugin only when the SHA-256 of what is left
 *      is in `scripts/seeds/greenhouse-codemod-shapes.json`, a list of shapes
 *      each read by a person or reviewer;
 *   3. regenerates the service and spec under their existing file names and
 *      writes `<key>-boards.json`: the old fixture body unchanged under the
 *      board URL the snapshot recorded, and `expected` from the shared plugin's
 *      mapping of that body, whose ids must equal the snapshot's;
 *   4. deletes the old fixture and leaves every other file alone.
 * stratolaunch is refused by name (Spec 10067 §3), a plugin that already
 * delegates is skipped, and an unknown shape or a plugin it cannot read stops
 * the run before any file is written. A second run changes nothing.
 *
 * Usage (via ts-node):
 *   ts-node --project tsconfig.base.json -r tsconfig-paths/register \
 *     scripts/codemod-greenhouse-delegate.ts [--write] [--shapes]
 * Without `--write` it is a dry run. `--shapes` prints every shape hash with its
 * plugin count and first plugin, to build the shape list.
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

import * as ts from 'typescript';
import { Logger } from '@nestjs/common';
import { Site } from '@ever-jobs/models';
import { GreenhouseService } from '@ever-jobs/source-ats-greenhouse';

import { IdentitySnapshot, SNAPSHOT_PATH, respondFrom, withStubbedGet } from './greenhouse-identity-snapshot';
import { AtsDelegateDescriptor, serviceFile, testFile } from './scaffold-ats-delegate-company-source';

const REPO = path.resolve(__dirname, '..');
export const SHAPES_PATH = path.join(REPO, 'scripts', 'seeds', 'greenhouse-codemod-shapes.json');
const REFUSED: Record<string, string> = {
  'source-company-stratolaunch': 'refused by name: it resolves its board and reads metadata itself (Spec 10067 §3)',
};
const BOARD_URL_RE = /^https:\/\/api\.greenhouse\.io\/v1\/boards\/([A-Za-z0-9_-]+)\/jobs(\?content=true)?$/;
const SPEC_NO = 10067;

export interface ShapeEntry {
  hash: string;
  /** Plugins with this shape when the list was built, and the one read. */
  count: number;
  example: string;
  description: string;
  reviewedBy: string;
  reviewedAt: string;
}

export interface Rewrite {
  pkg: string;
  hash: string;
  descriptor: AtsDelegateDescriptor;
  /** Files to write, by path relative to the root. */
  files: Record<string, string>;
  /** Files to delete, by path relative to the root. */
  deletes: string[];
}

export interface CodemodReport {
  rewrite: Rewrite[];
  alreadyDelegate: string[];
  refused: Array<{ pkg: string; reason: string }>;
}

export interface CodemodOptions {
  root: string;
  write: boolean;
  snapshot: IdentitySnapshot;
  shapes?: ShapeEntry[];
}

/** The per-plugin values the shape check replaces and the descriptor carries. */
export interface Literals {
  pkg: string;
  key: string;
  enumKey: string;
  serviceName: string;
  className: string;
  moduleName: string;
  displayName: string;
  slug: string;
  companyDomains: string[];
  docComment: string;
  serviceRel: string;
  specRel: string;
  fixtureRel: string;
}

function fail(pkg: string, why: string): never {
  throw new Error(`${pkg}: cannot read: ${why}`);
}

function only<T>(pkg: string, what: string, items: T[]): T {
  if (items.length !== 1) fail(pkg, `expected one ${what}, found ${items.length}`);
  return items[0];
}

function stringValue(node: ts.Node | undefined): string | undefined {
  return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined;
}

/** Top-level `const NAME = '<string>'` declarations, to resolve `name: COMPANY_NAME`. */
function stringConsts(sf: ts.SourceFile): Map<string, string> {
  const out = new Map<string, string>();
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      const v = stringValue(d.initializer);
      if (ts.isIdentifier(d.name) && v !== undefined) out.set(d.name.text, v);
    }
  }
  return out;
}

function readLiterals(root: string, pkg: string): Literals {
  const dir = path.join(root, 'packages', 'plugins', pkg);
  const key = pkg.replace(/^source-company-/, '');
  const srcFiles = fs.readdirSync(path.join(dir, 'src'));
  const serviceRel = path.join('src', only(pkg, '*.service.ts', srcFiles.filter((f) => f.endsWith('.service.ts'))));
  const moduleRel = path.join('src', only(pkg, '*.module.ts', srcFiles.filter((f) => f.endsWith('.module.ts'))));
  const testFiles = fs.readdirSync(path.join(dir, '__tests__'));
  const specRel = path.join('__tests__', only(pkg, 'spec', testFiles.filter((f) => f.endsWith('.spec.ts'))));
  const fixtures = fs.readdirSync(path.join(dir, '__tests__', 'fixtures'));
  const fixtureRel = path.join('__tests__', 'fixtures', only(pkg, 'fixture', fixtures));

  const source = fs.readFileSync(path.join(dir, serviceRel), 'utf8');
  const sf = ts.createSourceFile(serviceRel, source, ts.ScriptTarget.Latest, true);
  const consts = stringConsts(sf);

  const classes = sf.statements.filter(ts.isClassDeclaration);
  const cls = only(pkg, 'class', classes);
  const serviceName = cls.name?.text ?? fail(pkg, 'anonymous class');
  if (!serviceName.endsWith('Service')) fail(pkg, `class ${serviceName} does not end in Service`);
  const decorator = only(
    pkg,
    '@SourcePlugin',
    (ts.getDecorators(cls) ?? []).filter(
      (d) => ts.isCallExpression(d.expression) && d.expression.expression.getText(sf) === 'SourcePlugin',
    ),
  );
  const arg = (decorator.expression as ts.CallExpression).arguments[0];
  if (!arg || !ts.isObjectLiteralExpression(arg)) fail(pkg, '@SourcePlugin has no object argument');
  const props = new Map<string, ts.Expression>();
  for (const p of arg.properties) {
    if (!ts.isPropertyAssignment(p) || !ts.isIdentifier(p.name)) fail(pkg, `unexpected @SourcePlugin member ${p.getText(sf)}`);
    props.set(p.name.text, p.initializer);
  }
  const extra = [...props.keys()].filter((k) => !['site', 'name', 'category', 'companyDomains'].includes(k));
  if (extra.length) fail(pkg, `@SourcePlugin carries ${extra.join(', ')}, which the converted plugin would drop`);
  if (stringValue(props.get('category')) !== 'company') fail(pkg, 'category is not company');
  const site = props.get('site');
  const enumKey = site && ts.isPropertyAccessExpression(site) && site.expression.getText(sf) === 'Site' ? site.name.text : undefined;
  if (!enumKey) fail(pkg, 'site is not Site.<KEY>');
  if ((Site as Record<string, string>)[enumKey] !== key) fail(pkg, `Site.${enumKey} is not '${key}'`);
  const nameNode = props.get('name');
  const displayName =
    stringValue(nameNode) ?? (nameNode && ts.isIdentifier(nameNode) ? consts.get(nameNode.text) : undefined);
  if (!displayName) fail(pkg, 'name is not a string');
  const domainsNode = props.get('companyDomains');
  let companyDomains: string[] = [];
  if (domainsNode) {
    if (!ts.isArrayLiteralExpression(domainsNode)) fail(pkg, 'companyDomains is not an array');
    companyDomains = domainsNode.elements.map((e) => stringValue(e) ?? fail(pkg, 'companyDomains holds a non-string'));
  }

  // The one statement holding the board URL, and the doc comment above it.
  const urlStatements = sf.statements.filter((st) => {
    let found = false;
    const visit = (n: ts.Node): void => {
      const v = stringValue(n);
      if (v !== undefined && v.includes('api.greenhouse.io')) found = true;
      n.forEachChild(visit);
    };
    visit(st);
    return found;
  });
  const urlStatement = only(pkg, 'statement naming api.greenhouse.io', urlStatements);
  if (!ts.isVariableStatement(urlStatement)) fail(pkg, 'the board URL is not a top-level const');
  const urlDecl = only(pkg, 'board URL declaration', [...urlStatement.declarationList.declarations]);
  const url = stringValue(urlDecl.initializer) ?? fail(pkg, 'the board URL is not a plain string');
  const slug = BOARD_URL_RE.exec(url)?.[1] ?? fail(pkg, `unexpected board URL ${url}`);
  const comments = (ts.getLeadingCommentRanges(source, urlStatement.getFullStart()) ?? []).filter((c) =>
    source.slice(c.pos, c.end).startsWith('/**'),
  );
  const doc = comments[comments.length - 1] ?? fail(pkg, 'no doc comment above the board URL');
  const docComment = source.slice(doc.pos, doc.end);

  // The old id template must be `<key>-<listing id>`: the generator always prefixes `<key>-`.
  if (!source.includes(`\`${key}-\${`)) fail(pkg, `no \`${key}-\${…}\` id template`);

  const moduleSource = fs.readFileSync(path.join(dir, moduleRel), 'utf8');
  const moduleName = only(pkg, 'module class', [...moduleSource.matchAll(/export class (\w+)/g)].map((m) => m[1]));
  const index = fs.readFileSync(path.join(dir, 'src', 'index.ts'), 'utf8');
  for (const name of [moduleName, serviceName]) {
    if (!new RegExp(`export \\{ ${name} \\}`).test(index)) fail(pkg, `src/index.ts does not export ${name}`);
  }

  return {
    pkg,
    key,
    enumKey,
    serviceName,
    className: serviceName.replace(/Service$/, ''),
    moduleName,
    displayName,
    slug,
    companyDomains,
    docComment,
    serviceRel,
    specRel,
    fixtureRel,
  };
}

/**
 * The service source with the plugin's literals replaced by placeholders,
 * comments dropped and tokens joined by one space. Identifiers are replaced
 * whole; inside strings and template parts a literal is replaced where no
 * letter or digit touches it.
 */
export function normalisedSource(source: string, lit: Omit<Literals, 'docComment'>): string {
  const sf = ts.createSourceFile('service.ts', source, ts.ScriptTarget.Latest, true);
  const identifiers = new Map<string, string>([
    [lit.serviceName, '__SERVICE__'],
    [lit.className, '__CLASS__'],
    [lit.enumKey, '__ENUM__'],
    [lit.moduleName, '__MODULE__'],
  ]);
  const inStrings: Array<[string, string]> = (
    [
      [lit.displayName, '__NAME__'],
      [lit.serviceName, '__SERVICE__'],
      [lit.className, '__CLASS__'],
      [lit.enumKey, '__ENUM__'],
      [lit.slug, '__SLUG__'],
      [lit.key, '__KEY__'],
      ...lit.companyDomains.map((d): [string, string] => [d, '__DOMAIN__']),
    ] as Array<[string, string]>
  ).sort((a, b) => b[0].length - a[0].length);
  const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tokens: string[] = [];
  const visit = (node: ts.Node): void => {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const children = node.getChildren(sf);
    if (children.length > 0) {
      children.forEach(visit);
      return;
    }
    if (node.kind === ts.SyntaxKind.EndOfFileToken) return;
    let text = node.getText(sf);
    if (ts.isIdentifier(node)) {
      text = identifiers.get(text) ?? text;
    } else if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      for (const [from, to] of inStrings) {
        text = text.replace(new RegExp(`(?<![A-Za-z0-9])${escape(from)}(?![A-Za-z0-9])`, 'g'), to);
      }
    }
    tokens.push(text);
  };
  visit(sf);
  return tokens.join(' ');
}

export function shapeHash(normalised: string): string {
  return crypto.createHash('sha256').update(normalised).digest('hex');
}

function descriptorOf(lit: Literals): AtsDelegateDescriptor {
  return {
    key: lit.key,
    enumKey: lit.enumKey,
    className: lit.className,
    displayName: lit.displayName,
    // A converted descriptor never prints these (Spec 10067 notes, Step 9).
    segment: '',
    industry: '',
    hq: '',
    companyDomains: lit.companyDomains,
    specNo: SPEC_NO,
    moduleName: lit.moduleName,
    serviceName: lit.serviceName,
    boards: [{ backend: 'greenhouse', slug: lit.slug, jobCount: 0, verifiedAt: '', listings: [] }],
    converted: { docComment: lit.docComment },
  };
}

/** `<key>-boards.json`: the old body under the recorded board URL, and the shared plugin's mapping of it. */
async function boardsFixture(lit: Literals, body: unknown, snapshot: IdentitySnapshot): Promise<string> {
  const recorded = snapshot[lit.pkg] ?? fail(lit.pkg, 'not in the identity snapshot');
  const url = recorded.url.split('?')[0];
  if (url !== `https://boards-api.greenhouse.io/v1/boards/${lit.slug}/jobs`) {
    fail(lit.pkg, `snapshot board ${recorded.url} is not slug ${lit.slug}`);
  }
  const responses = { [url]: body };
  const { result, urls } = await withStubbedGet(respondFrom(responses), () =>
    new GreenhouseService().scrape({ companySlug: lit.slug, resultsWanted: 1000 } as never),
  );
  if (urls.length !== 1 || urls[0] !== recorded.url) fail(lit.pkg, `shared plugin requested ${urls.join(', ')}`);
  const expected = result.jobs.map((j) => ({
    id: lit.key + '-' + String(j.id).replace(/^gh-/, ''),
    title: j.title,
  }));
  const ids = expected.map((e) => e.id).sort();
  const want = recorded.rows.map((r) => r.id).sort();
  if (JSON.stringify(ids) !== JSON.stringify(want)) {
    fail(lit.pkg, `shared plugin ids ${ids.join(', ')} differ from the snapshot ${want.join(', ')}`);
  }
  const fixture = {
    note:
      `Board response from the plugin's hand-rolled fixture, unchanged (Spec ${SPEC_NO}); ` +
      '`expected` is the shared Greenhouse plugin\'s mapping of it.',
    backend: 'greenhouse',
    boards: [{ input: { companySlug: lit.slug }, atsIdPrefix: 'gh-' }],
    responses,
    expected,
  };
  return JSON.stringify(fixture, null, 2) + '\n';
}

function loadShapes(): ShapeEntry[] {
  return (JSON.parse(fs.readFileSync(SHAPES_PATH, 'utf8')) as { shapes: ShapeEntry[] }).shapes;
}

/** Candidates: company services naming the board API or delegating to Greenhouse. */
function candidates(root: string): string[] {
  const plugins = path.join(root, 'packages', 'plugins');
  return fs
    .readdirSync(plugins)
    .filter((pkg) => pkg.startsWith('source-company-'))
    .filter((pkg) => {
      const src = path.join(plugins, pkg, 'src');
      if (!fs.existsSync(src)) return false;
      return fs
        .readdirSync(src)
        .filter((f) => f.endsWith('.service.ts'))
        .some((f) => /api\.greenhouse\.io|Site\.GREENHOUSE/.test(fs.readFileSync(path.join(src, f), 'utf8')));
    })
    .sort();
}

interface Classified {
  alreadyDelegate: string[];
  refused: Array<{ pkg: string; reason: string }>;
  toRewrite: Array<{ lit: Literals; hash: string }>;
}

function classify(root: string): Classified {
  const out: Classified = { alreadyDelegate: [], refused: [], toRewrite: [] };
  for (const pkg of candidates(root)) {
    if (REFUSED[pkg]) {
      out.refused.push({ pkg, reason: REFUSED[pkg] });
      continue;
    }
    const src = path.join(root, 'packages', 'plugins', pkg, 'src');
    const sources = fs
      .readdirSync(src)
      .filter((f) => f.endsWith('.service.ts'))
      .map((f) => fs.readFileSync(path.join(src, f), 'utf8'));
    if (sources.some((s) => s.includes('getScraper('))) {
      out.alreadyDelegate.push(pkg);
      continue;
    }
    const lit = readLiterals(root, pkg);
    const source = fs.readFileSync(path.join(root, 'packages', 'plugins', pkg, lit.serviceRel), 'utf8');
    out.toRewrite.push({ lit, hash: shapeHash(normalisedSource(source, lit)) });
  }
  return out;
}

export async function runCodemod(opts: CodemodOptions): Promise<CodemodReport> {
  const shapes = new Set((opts.shapes ?? loadShapes()).map((s) => s.hash));
  const { alreadyDelegate, refused, toRewrite } = classify(opts.root);
  const unknown = toRewrite.filter((r) => !shapes.has(r.hash));
  if (unknown.length) {
    throw new Error(
      `unknown shape in ${unknown.length} plugin(s), nothing written: ` +
        unknown.map((r) => `${r.lit.pkg} (${r.hash})`).join(', '),
    );
  }

  // Build every output in memory first, so a failure writes nothing.
  const rewrite: Rewrite[] = [];
  for (const { lit, hash } of toRewrite) {
    const dir = path.join('packages', 'plugins', lit.pkg);
    const body = JSON.parse(fs.readFileSync(path.join(opts.root, dir, lit.fixtureRel), 'utf8')) as unknown;
    if (!Array.isArray((body as { jobs?: unknown })?.jobs)) fail(lit.pkg, 'the fixture has no top-level jobs array');
    const descriptor = descriptorOf(lit);
    const boardsRel = path.join(dir, '__tests__', 'fixtures', `${lit.key}-boards.json`);
    const files: Record<string, string> = {
      [path.join(dir, lit.serviceRel)]: serviceFile(descriptor),
      [path.join(dir, lit.specRel)]: testFile(descriptor),
      [boardsRel]: await boardsFixture(lit, body, opts.snapshot),
    };
    const oldFixture = path.join(dir, lit.fixtureRel);
    rewrite.push({ pkg: lit.pkg, hash, descriptor, files, deletes: oldFixture === boardsRel ? [] : [oldFixture] });
  }

  if (opts.write) {
    for (const r of rewrite) {
      for (const [rel, content] of Object.entries(r.files)) fs.writeFileSync(path.join(opts.root, rel), content);
      for (const rel of r.deletes) fs.rmSync(path.join(opts.root, rel));
    }
  }
  return { rewrite, alreadyDelegate, refused };
}

/** Every shape hash with its plugin count and first plugin, for building the shape list. */
export function shapeCensus(root: string): Array<{ hash: string; count: number; example: string; plugins: string[] }> {
  const byHash = new Map<string, string[]>();
  for (const { lit, hash } of classify(root).toRewrite) byHash.set(hash, [...(byHash.get(hash) ?? []), lit.pkg]);
  return [...byHash.entries()]
    .map(([hash, plugins]) => ({ hash, count: plugins.length, example: plugins[0], plugins }))
    .sort((a, b) => b.count - a.count || a.example.localeCompare(b.example));
}

async function main(): Promise<void> {
  Logger.overrideLogger(false);
  if (process.argv.includes('--shapes')) {
    for (const s of shapeCensus(REPO)) process.stdout.write(`${s.hash} ${s.count} ${s.example}\n`);
    return;
  }
  const write = process.argv.includes('--write');
  const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8')) as IdentitySnapshot;
  const report = await runCodemod({ root: REPO, write, snapshot });
  const refused = report.refused.map((r) => r.pkg.replace(/^source-company-/, '')).join(', ');
  process.stdout.write(
    `${report.rewrite.length} to rewrite, ${report.alreadyDelegate.length} already delegate, ` +
      `${report.refused.length} refused (${refused}), 0 unknown shape${write ? ' — written' : ' — dry run'}\n`,
  );
}

if (require.main === module) {
  main().catch((err: Error) => {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  });
}
