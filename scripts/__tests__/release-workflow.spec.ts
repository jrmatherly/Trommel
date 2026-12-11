/**
 * Spec 10005 §4.1 — guards on `.github/workflows/release-image.yml`, its gate
 * script `.github/scripts/check-release.sh`, the three version literals a
 * release bumps by hand, (§2) the list of workflows the fork has, and (§6) which
 * bot may propose which dependency update.
 *
 * String-level parsing on purpose, as in `ci-workflow.spec.ts`: no YAML parser
 * is a declared dependency.
 */

import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const REPO_ROOT = path.join(__dirname, '..', '..');
const WORKFLOW_PATH = path.join(REPO_ROOT, '.github', 'workflows', 'release-image.yml');
const GATE_PATH = path.join(REPO_ROOT, '.github', 'scripts', 'check-release.sh');

const read = (...parts: string[]) => fs.readFileSync(path.join(REPO_ROOT, ...parts), 'utf8');

// Comments may explain what the workflow leaves out (`:latest`); only live YAML counts.
const live = fs
  .readFileSync(WORKFLOW_PATH, 'utf8')
  .split(/\r?\n/)
  .filter((l) => !/^\s*#/.test(l))
  .map((l) => l.replace(/\s+#.*$/, ''))
  .join('\n');

/** The lines nested under the first line that equals `header`, with their indentation removed. */
function nested(text: string, header: string): string[] {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l === header);
  if (at === -1) return [];
  const indent = header.length - header.trimStart().length;
  const out: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() === '') continue;
    if (line.length - line.trimStart().length <= indent) break;
    out.push(line.trim());
  }
  return out;
}

/** The step whose `id:` is given, from its `- name:` line to the next step. */
function step(id: string): string {
  const steps = live.split(/\n(?= {6}- name:)/);
  return steps.find((s) => new RegExp(`^ {8}id: ${id}$`, 'm').test(s)) ?? '';
}

describe('release-image.yml (Spec 10005 §4.1)', () => {
  it('runs on a version tag and on a manual dispatch, and nothing else', () => {
    expect(nested(live, 'on:')).toEqual(['push:', 'tags: ["v[0-9]+.[0-9]+.[0-9]+"]', 'workflow_dispatch:']);
  });

  it('grants read at the top and, to the job, exactly read, package write and reading workflow runs', () => {
    expect(nested(live, 'permissions:')).toEqual(['contents: read']);
    // A job-level block replaces the top-level one, so `contents: read` is repeated.
    expect(nested(live, '    permissions:')).toEqual(['contents: read', 'packages: write', 'actions: read']);
  });

  it('runs on a fixed runner, never cancels a run, and keeps no credential in the checkout', () => {
    expect(live).toContain('    runs-on: ubuntu-26.04');
    expect(nested(live, 'concurrency:')).toEqual([
      'group: ${{ github.workflow }}-${{ github.ref }}',
      'cancel-in-progress: false',
    ]);
    expect(live).toContain('persist-credentials: false');
  });

  it('pins every action to a full commit SHA', () => {
    const uses = [...live.matchAll(/uses["']?\s*:\s*(\S+)/g)].map((m) => m[1]);
    expect(uses.length).toBeGreaterThan(0); // control: the workflow uses actions
    expect(uses.filter((u) => !/^(actions|docker)\/[\w.-]+@[0-9a-f]{40}$/.test(u))).toEqual([]);
  });

  it('gates on check-release.sh before anything is built, and nothing can skip the gate', () => {
    const gate = step('release');
    // The ref's name and type come from GitHub, never a literal: a literal would pass on any ref.
    expect(nested(gate, '        env:')).toEqual([
      'REF_NAME: ${{ github.ref_name }}',
      'REF_TYPE: ${{ github.ref_type }}',
      'GH_TOKEN: ${{ github.token }}',
    ]);
    expect(gate).toMatch(/^ {8}run: bash \.github\/scripts\/check-release\.sh >> "\$GITHUB_OUTPUT"$/m);
    expect(gate).not.toMatch(/^\s+(if|continue-on-error):/m);
    expect(live.indexOf('id: release')).toBeLessThan(live.indexOf('docker/build-push-action'));
  });

  it('puts no ${{ }} expression in a shell script', () => {
    // An expression in a script is pasted in before the shell parses it. Values reach a script through env.
    const scripts = live.split(/\n(?= {6}- name:)/).flatMap((s) => {
      const oneLine = /^ {8}run: (?!\|)(.*)$/m.exec(s);
      return oneLine ? [oneLine[1]] : nested(s, '        run: |');
    });
    expect(scripts.length).toBeGreaterThan(0); // control: the workflow has scripts
    expect(scripts.filter((l) => l.includes('${{'))).toEqual([]);
  });

  it('derives both image names from the repository, lower-cased, and writes no registry path', () => {
    expect(live).toContain('echo "API_IMAGE=ghcr.io/${GITHUB_REPOSITORY,,}-api"');
    expect(live).toContain('echo "MCP_IMAGE=ghcr.io/${GITHUB_REPOSITORY,,}-mcp"');
    expect(live.match(/ghcr\.io\/\S+/g)).toEqual([
      'ghcr.io/${GITHUB_REPOSITORY,,}-api"',
      'ghcr.io/${GITHUB_REPOSITORY,,}-mcp"',
    ]);
  });

  it.each([
    ['api', './Dockerfile', 'API_IMAGE'],
    ['mcp', './.deploy/mcp/Dockerfile', 'MCP_IMAGE'],
  ])('builds the %s image for linux/amd64 with provenance, an SBOM and its labels', (id, file, image) => {
    const build = step(id);
    expect(build).toContain('uses: docker/build-push-action@');
    for (const line of [
      'context: .',
      `file: ${file}`,
      'target: runtime',
      'platforms: linux/amd64',
      'push: true',
      'provenance: mode=max',
      'sbom: true',
    ]) {
      expect(build).toMatch(new RegExp(`^ {10}${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
    }
    expect(nested(build, '          tags: |')).toEqual([
      `\${{ env.${image} }}:\${{ steps.release.outputs.version }}`,
      `\${{ env.${image} }}:\${{ github.sha }}`,
    ]);
    expect(nested(build, '          labels: |')).toEqual([
      'org.opencontainers.image.source=${{ github.server_url }}/${{ github.repository }}',
      'org.opencontainers.image.revision=${{ github.sha }}',
      'org.opencontainers.image.version=${{ steps.release.outputs.version }}',
    ]);
  });

  it('pushes the API image first and never tags latest', () => {
    expect(live.indexOf('id: api')).toBeGreaterThan(-1);
    expect(live.indexOf('id: api')).toBeLessThan(live.indexOf('id: mcp'));
    expect(live).not.toMatch(/latest/i);
  });

  it('gives the MCP build its own cache scope', () => {
    expect(step('api')).toContain('cache-from: type=gha\n');
    expect(step('mcp')).toContain('cache-from: type=gha,scope=mcp\n');
    expect(step('mcp')).toContain('cache-to: type=gha,mode=max,scope=mcp\n');
  });

  it('prints name:version@digest for both images in the job summary', () => {
    expect(live).toContain('API_DIGEST: ${{ steps.api.outputs.digest }}');
    expect(live).toContain('MCP_DIGEST: ${{ steps.mcp.outputs.digest }}');
    expect(live).toContain('echo "\\`${API_IMAGE}:${VERSION}@${API_DIGEST}\\`"');
    expect(live).toContain('echo "\\`${MCP_IMAGE}:${VERSION}@${MCP_DIGEST}\\`"');
    expect(live).toContain('>> "$GITHUB_STEP_SUMMARY"');
  });
});

describe('check-release.sh (Spec 10005 §4.1)', () => {
  const SHA = '0123456789abcdef0123456789abcdef01234567';
  let dir: string;
  let ghLog: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-release-'));
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version: '0.1.0' }));
    // A stand-in for the GitHub CLI: it records its arguments and answers with FAKE_GH.
    // The gate must never reach GitHub from a test.
    fs.mkdirSync(path.join(dir, 'bin'));
    fs.writeFileSync(
      path.join(dir, 'bin', 'gh'),
      '#!/usr/bin/env bash\necho "$*" >> "$GH_LOG"\n[[ "$FAKE_GH" == fail ]] && { echo "gh: HTTP 500" >&2; exit 1; }\necho "$FAKE_GH"\n',
      { mode: 0o755 },
    );
    ghLog = path.join(dir, 'gh.log');
  });
  beforeEach(() => fs.rmSync(ghLog, { force: true }));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  /** `gh` is what the stand-in prints as the number of successful CI runs, or `fail`. */
  const gate = (ref: string | undefined, type: string | null = 'tag', gh = '1', sha: string | null = SHA) => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}`,
      GH_LOG: ghLog,
      FAKE_GH: gh,
      GITHUB_REPOSITORY: 'Some-Owner/Some-Repo',
    };
    delete env.GITHUB_SHA;
    if (sha !== null) env.GITHUB_SHA = sha;
    delete env.REF_NAME;
    delete env.REF_TYPE;
    if (ref !== undefined) env.REF_NAME = ref;
    if (type !== null) env.REF_TYPE = type;
    return spawnSync('bash', [GATE_PATH], { cwd: dir, env, encoding: 'utf8' });
  };
  const ghCalls = () => (fs.existsSync(ghLog) ? fs.readFileSync(ghLog, 'utf8').trim().split('\n') : []);

  it('asks GitHub for a successful ci.yml run on exactly this commit', () => {
    expect(gate('v0.1.0').status).toBe(0);
    // The whole call, so an extra parameter or a changed filter cannot ride along. No `status=`
    // parameter: GitHub's status filter can leave a finished run out, so the script filters the runs itself.
    // The stand-in never evaluates the jq text; a run against a real repository covers that.
    expect(ghCalls()).toEqual([
      `api repos/Some-Owner/Some-Repo/actions/workflows/ci.yml/runs?head_sha=${SHA}&event=push&per_page=100 --jq [.workflow_runs[] | select(.head_sha == "${SHA}" and .event == "push" and .status == "completed" and .conclusion == "success")] | length`,
    ]);
  });

  it.each(['0', '08', '-1', '', 'null', 'fail'])('refuses a commit when the CI lookup answers "%s"', (gh) => {
    const run = gate('v0.1.0', 'tag', gh);
    expect(run.status).toBe(1);
    expect(run.stdout).toBe('');
    expect(run.stderr).toContain(SHA);
  });

  // GitHub ignores an empty head_sha and counts every successful run, so the gate must not send one.
  it.each([null, '', '0123abc', `${SHA}&status=completed`])(
    'refuses a commit SHA of "%s" without asking GitHub',
    (sha) => {
      const run = gate('v0.1.0', 'tag', '9', sha);
      expect(run.status).toBe(1);
      expect(run.stdout).toBe('');
      expect(run.stderr).toContain('GITHUB_SHA');
      expect(ghCalls()).toEqual([]);
    },
  );

  it('does not ask GitHub about a ref it has already refused', () => {
    gate('develop');
    gate('v0.2.0');
    gate('v0.1.0', 'branch');
    expect(ghCalls()).toEqual([]);
  });

  it.each(['branch', '', null])('refuses a ref named like a release whose type is "%s"', (type) => {
    const run = gate('v0.1.0', type);
    expect(run.status).toBe(1);
    expect(run.stdout).toBe('');
    expect(run.stderr).toContain('not a release tag');
  });

  it('prints the version for a tag that matches package.json', () => {
    const run = gate('v0.1.0');
    expect(run.status).toBe(0);
    expect(run.stdout).toBe('version=0.1.0\n');
  });

  it.each(['v0.1', 'v0.1.0-rc1', 'v0.1.0.1', '0.1.0', 'develop', 'refs/tags/v0.1.0', ''])(
    'refuses the ref "%s" and prints nothing on stdout',
    (ref) => {
      const run = gate(ref);
      expect(run.status).toBe(1);
      expect(run.stdout).toBe('');
      expect(run.stderr).toContain('not a release tag');
    },
  );

  it('refuses an unset ref', () => {
    expect(gate(undefined).status).toBe(1);
  });

  it('refuses a tag whose version is not the one in package.json, and names both', () => {
    const run = gate('v0.2.0');
    expect(run.status).toBe(1);
    expect(run.stdout).toBe('');
    expect(run.stderr).toContain('0.2.0');
    expect(run.stderr).toContain('0.1.0');
  });
});

describe("upstream's publish and deploy workflows (Spec 10005 §2)", () => {
  const WORKFLOWS = ['ci.yml', 'release-image.yml'];

  // An upstream port can bring either removed file back under any name, so the whole
  // directory is held. A workflow the fork adds on purpose is added to the list.
  it('the fork has exactly its two workflows', () => {
    expect(fs.readdirSync(path.join(REPO_ROOT, '.github', 'workflows')).sort()).toEqual(WORKFLOWS);
  });

  it.each(WORKFLOWS)("%s names neither upstream's registry path nor its deploy switch", (name) => {
    expect(read('.github', 'workflows', name)).not.toMatch(/ghcr\.io\/ever-jobs|DO_ENABLED/);
  });
});

describe('the Node version (Spec 10005 §6, Q-141)', () => {
  // Renovate reads these places through three sources that can disagree for days, and it does not
  // read the ci.yml matrix at all. A pull request that moves only some of them fails here.
  it('is the same in .node-version, both Dockerfiles, every ci.yml entry and CLAUDE.md', () => {
    const want = read('.node-version').trim();
    expect(want).toMatch(/^\d+\.\d+\.\d+$/);
    const ci = read('.github', 'workflows', 'ci.yml');
    const pins = (text: string, re: RegExp) => [...text.matchAll(re)].map((m) => m[1]);
    const dockerfiles = [read('Dockerfile'), read('.deploy', 'mcp', 'Dockerfile')];
    const fromNode = dockerfiles.flatMap((d) => pins(d, /^FROM node:(\S+?)-alpine/gm));
    const inCi = pins(ci, /^\s*node-version: \[?([\d.]+)\]?\s*$/gm);
    const inClaudeMd = pins(read('CLAUDE.md'), /`\.node-version` \(([\d.]+)\)/g);
    // Controls: a pin written in a form the patterns do not read must fail here, not drop out.
    // Every `FROM` that names an image is a Node base, and one `node-version:` line reads the matrix.
    expect(fromNode.length).toBe(dockerfiles.flatMap((d) => d.match(/^FROM \S*[:/]/gm) ?? []).length);
    expect(fromNode.length).toBe(4);
    expect(inCi.length).toBe((ci.match(/^\s*node-version:/gm) ?? []).length - 1);
    expect(inClaudeMd.length).toBe(1);
    expect([...fromNode, ...inCi, ...inClaudeMd].filter((v) => v !== want)).toEqual([]);
  });
});

describe('dependency updates (Spec 10005 §6, Q-141)', () => {
  // Upstream's Dependabot file scans every workspace package.json; an upstream port must not bring it back.
  // Deleted, not emptied: GitHub rejects `updates: []` with a failing check on the commit.
  it('there is no Dependabot version-update file', () => {
    for (const name of ['dependabot.yml', 'dependabot.yaml']) {
      expect(fs.existsSync(path.join(REPO_ROOT, '.github', name))).toBe(false);
    }
  });

  it('Renovate leaves npm to the lockfile procedure', () => {
    const managers: string[] = JSON.parse(read('renovate.json')).enabledManagers;
    expect(managers).toEqual(['github-actions', 'dockerfile', 'nodenv']);
  });
});

describe('the version literals a release bumps (Spec 10005 §3)', () => {
  it('agree across package.json, the OpenAPI document and the MCP server', () => {
    const pkg = JSON.parse(read('package.json')).version;
    expect(pkg).toMatch(/^\d+\.\d+\.\d+$/);
    // Spec 10064: the API's one version literal.
    expect(/API_VERSION = '([^']+)'/.exec(read('apps', 'api', 'src', 'version.ts'))?.[1]).toBe(pkg);
    expect(/const SERVER_VERSION = '([^']+)'/.exec(read('apps', 'mcp', 'src', 'index.ts'))?.[1]).toBe(pkg);
  });

  // Spec 10006: the image starts with `node`, not npm, so `/health` reports the fallback.
  it('also agree with apps/mcp/package.json and the lockfile', () => {
    const pkg = JSON.parse(read('package.json')).version;
    expect(JSON.parse(read('apps', 'mcp', 'package.json')).version).toBe(pkg);
    const lock = JSON.parse(read('package-lock.json'));
    expect([lock.version, lock.packages[''].version, lock.packages['apps/mcp'].version]).toEqual([pkg, pkg, pkg]);
  });

  it('takes the OpenAPI version and the /health fallback from API_VERSION (Spec 10064)', () => {
    const openapi = read('apps', 'api', 'src', 'openapi.ts');
    const health = read('apps', 'api', 'src', 'health', 'health.controller.ts');
    expect(openapi).toMatch(/\.setVersion\(API_VERSION\)/);
    expect(health).toMatch(/'npm_package_version', API_VERSION\)/);
    for (const text of [openapi, health]) expect(text).not.toMatch(/\d+\.\d+\.\d+/);
  });
});
