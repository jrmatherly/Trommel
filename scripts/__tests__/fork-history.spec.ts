/**
 * `.github/scripts/fork-history.sh` (shared byte for byte with Assay) run against throwaway
 * repositories: an "upstream" with history A-B-C and a fork started at B. The watermark's
 * GitHub URL is redirected to the local upstream with `url.<path>.insteadOf`, so nothing
 * leaves the machine. Needs bash, git and jq (all on ubuntu-latest).
 */

import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const SCRIPT = path.join(__dirname, '..', '..', '.github', 'scripts', 'fork-history.sh');
const UPSTREAM_URL = 'https://github.com/example/upstream.git';
const UNRELATED_URL = 'https://github.com/example/unrelated.git';
const MISSING_URL = 'https://github.com/example/missing.git';

let root: string;
let env: NodeJS.ProcessEnv;

function git(cwd: string, ...args: string[]): string {
  const run = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout.trim();
}

function commit(cwd: string, name: string): string {
  fs.writeFileSync(path.join(cwd, name), name);
  git(cwd, 'add', name);
  git(cwd, 'commit', '-q', '-m', name);
  return git(cwd, 'rev-parse', 'HEAD');
}

function makeRepo(name: string): string {
  const dir = path.join(root, name);
  fs.mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'develop');
  return dir;
}

/** A fresh fork at upstream's B, with one commit of its own and the given watermark fields. */
function makeFork(fields: Record<string, string>): string {
  const dir = path.join(root, `fork-${fs.readdirSync(root).length}`);
  git(root, 'clone', '-q', '--no-local', path.join(root, 'upstream'), dir);
  git(dir, 'reset', '-q', '--hard', 'HEAD~1');
  fs.mkdirSync(path.join(dir, 'docs', 'upstream-review'), { recursive: true });
  const watermark = { upstreamUrl: UPSTREAM_URL, upstreamBranch: 'develop', forkPointSha: forkPoint, ...fields };
  fs.writeFileSync(path.join(dir, 'docs', 'upstream-review', 'watermark.json'), JSON.stringify(watermark));
  commit(dir, 'fork-only');
  return dir;
}

function runScript(cwd: string): { status: number | null; out: string } {
  const run = spawnSync('bash', [SCRIPT], { cwd, env, encoding: 'utf8', timeout: 30_000 });
  return { status: run.status, out: `${run.stdout}${run.stderr}` };
}

let forkPoint: string;
let upstreamTip: string;

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fork-history-')));
  env = {
    PATH: process.env.PATH,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.com',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.com',
    GIT_CONFIG_COUNT: '3',
    GIT_CONFIG_KEY_0: `url.${path.join(root, 'upstream')}.insteadOf`,
    GIT_CONFIG_VALUE_0: UPSTREAM_URL,
    GIT_CONFIG_KEY_1: `url.${path.join(root, 'unrelated')}.insteadOf`,
    GIT_CONFIG_VALUE_1: UNRELATED_URL,
    // A path with no repository, so the fetch fails as an outage would.
    GIT_CONFIG_KEY_2: `url.${path.join(root, 'missing')}.insteadOf`,
    GIT_CONFIG_VALUE_2: MISSING_URL,
  };
  const upstream = makeRepo('upstream');
  commit(upstream, 'A');
  forkPoint = commit(upstream, 'B');
  upstreamTip = commit(upstream, 'C');
  commit(makeRepo('unrelated'), 'X');
});

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('.github/scripts/fork-history.sh', () => {
  it('passes a fork that only ports', () => {
    const run = runScript(makeFork({}));
    expect(run).toEqual({ status: 0, out: expect.stringContaining('No upstream develop history past the fork point') });
  });

  it('fails a fork that merged upstream past the fork point', () => {
    const fork = makeFork({});
    git(fork, 'pull', '-q', '--no-rebase', '--no-edit', 'origin', 'develop');
    const run = runScript(fork);
    expect(run.status).toBe(1);
    expect(run.out).toContain('::error::HEAD shares history with upstream past the fork point');
  });

  it.each([
    ['not a SHA', 'not-a-sha'],
    ['an abbreviated SHA', 'abc1234'],
    ['a SHA of no commit here', 'f'.repeat(40)],
    // Upstream's tip is in the clone's objects but not in HEAD: it would hide every merge.
    ['a commit outside HEAD', 'upstream-tip'],
  ])('fails with a clear error when forkPointSha is %s', (_, value) => {
    const sha = value === 'upstream-tip' ? upstreamTip : value;
    const run = runScript(makeFork({ forkPointSha: sha }));
    expect(run.status).toBe(1);
    expect(run.out).toContain(`::error::docs/upstream-review/watermark.json forkPointSha is not a commit in HEAD's history: ${sha}`);
    expect(run.out).not.toContain('shares history');
  });

  it.each([
    ['a refspec that writes a local ref', '+develop:refs/heads/pwned'],
    ['an option', '--upload-pack=touch'],
    ['a space', 'develop main'],
    ['a name git refuses', 'develop..x'],
    ['a name ending in a slash', 'develop/'],
  ])('refuses an upstreamBranch that is %s, before fetching', (_, branch) => {
    const fork = makeFork({ upstreamBranch: branch });
    const run = runScript(fork);
    expect(run.status).toBe(1);
    expect(run.out).toContain('::error::docs/upstream-review/watermark.json upstreamBranch is not a branch name');
    expect(git(fork, 'for-each-ref', '--format=%(refname)', 'refs/heads/pwned')).toBe('');
  });

  it('fails when upstream answers but has no such branch, so a typo does not turn the check off', () => {
    const run = runScript(makeFork({ upstreamBranch: 'no-such-branch' }));
    expect(run.status).toBe(1);
    expect(run.out).toContain('::error::docs/upstream-review/watermark.json upstreamBranch no-such-branch does not exist');
  });

  it('passes with a warning when upstream cannot be reached', () => {
    const run = runScript(makeFork({ upstreamUrl: MISSING_URL }));
    expect(run.status).toBe(0);
    expect(run.out).toContain('::warning::Could not fetch');
  });

  it('fails when merge-base errors instead of reading it as unrelated history', () => {
    const fork = makeFork({});
    // A git wrapper on PATH that breaks only `merge-base --all`.
    const bin = path.join(fork, '.bin');
    fs.mkdirSync(bin);
    const realGit = spawnSync('bash', ['-c', 'command -v git'], { env, encoding: 'utf8' }).stdout.trim();
    fs.writeFileSync(
      path.join(bin, 'git'),
      `#!/usr/bin/env bash\n[[ "$1 $2" == "merge-base --all" ]] && { echo "fatal: broken" >&2; exit 128; }\nexec ${realGit} "$@"\n`,
      { mode: 0o755 },
    );
    const run = spawnSync('bash', [SCRIPT], { cwd: fork, env: { ...env, PATH: `${bin}:${env.PATH}` }, encoding: 'utf8' });
    expect(run.status).toBe(1);
    expect(`${run.stdout}${run.stderr}`).toContain('::error::git merge-base failed');
  });

  it('passes unrelated history with a notice that nothing was checked', () => {
    const run = runScript(makeFork({ upstreamUrl: UNRELATED_URL }));
    expect(run.status).toBe(0);
    expect(run.out).toContain('::notice::');
    expect(run.out).toContain('shares no history');
  });
});
