/**
 * The fork ports upstream commits one at a time and never merges upstream
 * (AGENTS.md §11). The git guard in `.claude/hooks/` reads command text and
 * misses some spellings (a remote name held in a shell variable, a script that
 * runs git), so this checks the outcome instead: the history since the fork
 * point holds no merge commit, and when an upstream ref is present, the merge
 * base with it is still the fork point. Commits land directly on `develop`, so
 * a merge commit of any kind is out of place. CI checks out the full history
 * for this (`fetch-depth: 0` in the Docs Lint job).
 */

import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '..', '..');
const UPSTREAM_REF = 'refs/remotes/upstream/develop';
const { forkPointSha } = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'docs', 'upstream-review', 'watermark.json'), 'utf8'),
) as { forkPointSha: string };

const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const succeeds = (...args: string[]): boolean => {
  try {
    git(...args);
    return true;
  } catch {
    return false;
  }
};

describe('fork history (AGENTS.md §11)', () => {
  it('has the full history to check', () => {
    // A shallow clone cannot see the fork point; give the CI checkout `fetch-depth: 0`.
    expect(git('rev-parse', '--is-shallow-repository')).toBe('false');
  });

  it('keeps the fork point as an ancestor of HEAD', () => {
    expect(succeeds('merge-base', '--is-ancestor', forkPointSha, 'HEAD')).toBe(true);
  });

  it('has no merge commit since the fork point', () => {
    // A pull-request run checks out GitHub's own merge of the branch as HEAD.
    const head = process.env.GITHUB_EVENT_NAME === 'pull_request' ? git('rev-parse', 'HEAD') : '';
    const merges = git('rev-list', '--merges', `${forkPointSha}..HEAD`)
      .split('\n')
      .filter((sha) => sha && sha !== head);
    // Port upstream changes with the upstream-review skill, one commit at a time.
    expect(merges).toEqual([]);
  });

  const hasUpstream = succeeds('rev-parse', '--verify', '--quiet', UPSTREAM_REF);
  (hasUpstream ? it : it.skip)('meets the upstream branch only at the fork point', () => {
    expect(git('merge-base', 'HEAD', UPSTREAM_REF)).toBe(forkPointSha);
  });
});
