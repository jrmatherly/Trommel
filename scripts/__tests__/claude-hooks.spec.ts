/**
 * The Claude Code hooks in `.claude/hooks/` enforce the fork's git rules and the
 * TypeScript-only rule. Their self-check, `test-hooks.sh`, runs here so a hook
 * that stops blocking fails `npm run test:scripts` and CI, not only a session
 * that remembers to run it. It needs bash, git and jq (all on ubuntu-latest).
 */

import { spawnSync } from 'child_process';
import * as path from 'path';

const SCRIPT = path.join(__dirname, '..', '..', '.claude', 'hooks', 'test-hooks.sh');

describe('.claude/hooks/test-hooks.sh', () => {
  it('every hook case passes', () => {
    const run = spawnSync('bash', [SCRIPT], { encoding: 'utf8', timeout: 60_000 });
    expect(run.error).toBeUndefined();
    // On failure the output lists each case that went the wrong way.
    expect({ status: run.status, output: `${run.stdout}${run.stderr}`.trim() }).toEqual({
      status: 0,
      output: 'all hook checks pass',
    });
  });
});
