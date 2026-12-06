/**
 * AGENTS.md hard rule 1, and the house style for scripts/: TypeScript only under
 * apps/, packages/ and scripts/; captured upstream bundles under __tests__/fixtures/
 * are the one exception. The `.claude/hooks/guard-source-files.sh` hook warns an
 * agent early but reads command text, so a file written by a program, or by an
 * agent the hook does not cover, gets past it. This checks what is tracked.
 */

import { execFileSync } from 'child_process';
import * as path from 'path';

const ROOT = path.join(__dirname, '..', '..');

describe('TypeScript only (AGENTS.md rule 1)', () => {
  it('tracks no .js, .cjs, .mjs, .jsx or .py file under apps/, packages/ or scripts/ outside __tests__/fixtures/', () => {
    const tracked = execFileSync('git', ['ls-files', '--', 'apps', 'packages', 'scripts'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    }).split('\n');
    expect(tracked.length).toBeGreaterThan(1000); // control: the listing worked
    const offenders = tracked.filter(
      (file) => /\.(js|cjs|mjs|jsx|py)$/i.test(file) && !file.includes('/__tests__/fixtures/'),
    );
    // Rewrite each as a .ts file.
    expect(offenders).toEqual([]);
  });
});
