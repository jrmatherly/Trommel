import { spawnSync } from 'child_process';
import * as path from 'path';

/**
 * Runs the CLI the way `npm run cli` does. commander reports `--help` through
 * the error handler with exit code 0, which `main.ts` must pass through.
 * `--help` returns before any command runs, so no request leaves the process.
 */
describe('cli --help', () => {
  it('prints usage and exits 0', () => {
    const root = path.resolve(__dirname, '../../..');
    const child = spawnSync(
      process.execPath,
      [
        require.resolve('ts-node/dist/bin.js'),
        '--project',
        'tsconfig.base.json',
        '-r',
        'tsconfig-paths/register',
        'apps/cli/src/main.ts',
        '--help',
      ],
      { cwd: root, encoding: 'utf8', timeout: 170_000 },
    );
    expect({ status: child.status, stderr: child.stderr }).toEqual({ status: 0, stderr: expect.any(String) });
    expect(child.stdout).toContain('Usage:');
  }, 180_000);
});
